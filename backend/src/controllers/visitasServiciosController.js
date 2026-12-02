const { notificarVisita } = require('../services/notificacionesServicios');
const pool = require('../config/db');
const { fallo, ejecutar } = require('../utils/errores');
const {
  horariosDisponibles,
  interpretarFechaHora,
  asignarAsesor,
  bloquearAgenda,
  aMinutos,
  aHora
} = require('../services/agendaService');

const DURACIONES = [30, 60, 90, 120];

function validarId(valor) {
  const id = Number(valor);

  if (!Number.isSafeInteger(id) || id < 1) {
    throw fallo('Identificador invalido');
  }

  return id;
}

function validarDuracion(valor) {
  const duracion = Number(valor ?? 60);

  if (!DURACIONES.includes(duracion)) {
    throw fallo('Selecciona una duracion valida');
  }

  return duracion;
}

async function solicitudVisible(
  usuario, id, db = pool, bloqueo = false
) {
  let propio = null;

  if (usuario.rol === 'Agente') {
    const [[asesor]] = await db.execute(
      `SELECT id_agente FROM agentes
       WHERE fk_usuario = ? AND activo = 1`,
      [usuario.id_usuario]
    );

    if (!asesor) {
      throw fallo('No tienes un perfil de asesor activo', 403);
    }

    propio = asesor.id_agente;

  } else if (usuario.rol !== 'Administrador') {
    throw fallo('Acceso no autorizado', 403);
  }

  const [[solicitud]] = await db.execute(
    `SELECT id, codigo, servicio, nombre,
            correo, telefono, estado, fk_agente,
            municipio, barrio, direccion
     FROM solicitudes_servicios
     WHERE id = ?
     ${bloqueo ? 'FOR UPDATE' : ''}`,
    [id]
  );

  if (!solicitud ||
      (propio !== null && solicitud.fk_agente !== propio)) {
    throw fallo('Solicitud no encontrada', 404);
  }

  return solicitud;
}

exports.listar = ejecutar(async (req, res) => {
  const id = validarId(req.params.id);

  const solicitud = await solicitudVisible(req.usuario, id);

  const [filas] = await pool.execute(
    `SELECT v.id_visita, v.fk_solicitud,
            v.fk_agente, v.fecha_inicio,
            v.fecha_fin, v.estado,
            v.observaciones, v.motivo_cancelacion,
            v.creada_en, v.actualizada_en,
            a.nombre AS asesor,
            TIMESTAMPDIFF(
              MINUTE, v.fecha_inicio, v.fecha_fin
            ) AS duracion
     FROM visitas_servicios v
     JOIN agentes a ON a.id_agente = v.fk_agente
     JOIN solicitudes_servicios s ON s.id = v.fk_solicitud
     WHERE v.fk_solicitud = ?
       AND (? = 1 OR s.fk_agente = ?)
     ORDER BY v.fecha_inicio DESC, v.id_visita DESC`,
    [
      id,
      req.usuario.rol === 'Administrador' ? 1 : 0,
      solicitud.fk_agente
    ]
  );

  res.json({ success: true, data: filas });
});

exports.disponibilidad = ejecutar(async (req, res) => {
  const id = validarId(req.params.id);
  const duracion = validarDuracion(req.query.duracion);
  const fecha = String(req.query.fecha || '');

  interpretarFechaHora(fecha, '12:00');

  const solicitud = await solicitudVisible(req.usuario, id);

  if (!solicitud.fk_agente) {
    throw fallo('Primero debes asignar un asesor', 409);
  }

  if (!['en atención', 'pendiente de visita',
         'visita confirmada'].includes(solicitud.estado)) {
    throw fallo('La solicitud no permite programar visitas', 409);
  }

  let excluirVisita = 0;

  if (req.query.id_visita) {
    excluirVisita = validarId(req.query.id_visita);

    const [[visita]] = await pool.execute(
      `SELECT id_visita FROM visitas_servicios
       WHERE id_visita = ?
         AND fk_solicitud = ?
         AND fk_agente = ?
         AND estado IN ('programada','reprogramada')`,
      [excluirVisita, id, solicitud.fk_agente]
    );

    if (!visita) {
      throw fallo('Visita activa no encontrada', 404);
    }
  }

  const horas = await horariosDisponibles(pool, fecha, {
    soloAgente: solicitud.fk_agente,
    duracion,
    excluirVisita
  });

  res.json({
    success: true,
    data: {
      fecha,
      duracion_min: duracion,
      fk_agente: solicitud.fk_agente,
      horas
    }
  });
});

exports.programar = ejecutar(async (req, res) => {
  const id = validarId(req.params.id);
  const duracion = validarDuracion(req.body.duracion);

  const { fecha, hora } = interpretarFechaHora(
    req.body.fecha,
    req.body.hora
  );

  const observaciones = String(
    req.body.observaciones || ''
  ).trim();

  if (observaciones.length > 2000) {
    throw fallo('Las observaciones son demasiado extensas');
  }

  if (aMinutos(hora) + duracion >= 1440) {
    throw fallo('La visita debe finalizar el mismo dia');
  }

  const db = await pool.getConnection();

  let resultado;
  let datosCorreo;

  try {
    await db.query(
      'SET TRANSACTION ISOLATION LEVEL READ COMMITTED'
    );

    await db.beginTransaction();
    await bloquearAgenda(db);

    const solicitud = await solicitudVisible(
      req.usuario, id, db, true
    );

    if (!['en atención', 'pendiente de visita']
        .includes(solicitud.estado)) {
      throw fallo(
        'El estado de la solicitud no permite programar visitas',
        409
      );
    }

    if (!solicitud.fk_agente) {
      throw fallo('Primero debes asignar un asesor', 409);
    }

    const [[existente]] = await db.execute(
      `SELECT id_visita FROM visitas_servicios
       WHERE fk_solicitud = ?
         AND estado IN ('programada','reprogramada')
       LIMIT 1 FOR UPDATE`,
      [id]
    );

    if (existente) {
      throw fallo(
        'La solicitud ya tiene una visita activa',
        409
      );
    }

    const asesor = await asignarAsesor(
      db, fecha, hora, {
        soloAgente: solicitud.fk_agente,
        duracion
      }
    );

    const inicio = `${fecha} ${hora}:00`;

    const fin = `${fecha} ${
      aHora(aMinutos(hora) + duracion)
    }:00`;

    const [visita] = await db.execute(
      `INSERT INTO visitas_servicios
       (fk_solicitud, fk_agente, fecha_inicio,
        fecha_fin, estado, observaciones)
       VALUES (?, ?, ?, ?, 'programada', ?)`,
      [
        id,
        asesor,
        inicio,
        fin,
        observaciones || null
      ]
    );

    await db.execute(
      `UPDATE solicitudes_servicios
       SET estado = 'visita confirmada'
       WHERE id = ?`,
      [id]
    );

    const nota = `Visita tecnica programada para ${fecha} a las ${hora}. Duracion: ${duracion} minutos.`;

    await db.execute(
      `INSERT INTO historial_servicios
       (fk_solicitud, fk_usuario,
        estado_anterior, estado_nuevo, observacion)
       VALUES (?, ?, ?, ?, ?)`,
      [
        id,
        req.usuario.id_usuario,
        solicitud.estado,
        'visita confirmada',
        nota
      ]
    );

    datosCorreo = solicitud;

    resultado = {
      id_visita: visita.insertId,
      fk_solicitud: id,
      fk_agente: asesor,
      fecha_inicio: inicio,
      fecha_fin: fin,
      duracion,
      estado: 'programada',
      estado_solicitud: 'visita confirmada'
    };

    await db.commit();

  } catch (e) {
    await db.rollback();
    throw e;

  } finally {
    db.release();
  }

  const notificaciones = await notificarVisita('programada', {
    ...datosCorreo,
    ...resultado
  });

  res.status(201).json({
    success: true,
    data: resultado,
    notificaciones
  });
});


exports.reprogramar = ejecutar(async (req, res) => {
  const id = validarId(req.params.id);
  const idVisita = validarId(req.params.idVisita);

  const { fecha, hora } = interpretarFechaHora(
    req.body.fecha,
    req.body.hora
  );

  const motivo = String(req.body.motivo || '').trim();

  if (!motivo || motivo.length > 500) {
    throw fallo('Indica un motivo de reprogramacion valido');
  }

  const db = await pool.getConnection();

  let resultado;
  let datosCorreo;

  try {
    await db.query(
      'SET TRANSACTION ISOLATION LEVEL READ COMMITTED'
    );

    await db.beginTransaction();
    await bloquearAgenda(db);

    const solicitud = await solicitudVisible(
      req.usuario, id, db, true
    );

    if (solicitud.estado !== 'visita confirmada') {
      throw fallo('La solicitud no tiene una visita confirmada', 409);
    }

    const [[visita]] = await db.execute(
      `SELECT *,
              TIMESTAMPDIFF(
                MINUTE, fecha_inicio, fecha_fin
              ) AS duracion
       FROM visitas_servicios
       WHERE id_visita = ?
         AND fk_solicitud = ?
       FOR UPDATE`,
      [idVisita, id]
    );

    if (!visita) {
      throw fallo('Visita no encontrada', 404);
    }

    if (!['programada', 'reprogramada'].includes(visita.estado)) {
      throw fallo('La visita ya no se puede reprogramar', 409);
    }

    if (visita.fk_agente !== solicitud.fk_agente) {
      throw fallo('El asesor de la visita no coincide con el responsable', 409);
    }

    const duracion = validarDuracion(
      req.body.duracion ?? visita.duracion
    );

    if (aMinutos(hora) + duracion >= 1440) {
      throw fallo('La visita debe finalizar el mismo dia');
    }

    await asignarAsesor(db, fecha, hora, {
      soloAgente: solicitud.fk_agente,
      duracion,
      excluirVisita: idVisita
    });

    const inicio = `${fecha} ${hora}:00`;

    const fin = `${fecha} ${
      aHora(aMinutos(hora) + duracion)
    }:00`;

    if (
      inicio === visita.fecha_inicio &&
      fin === visita.fecha_fin
    ) {
      throw fallo('Selecciona un horario o duracion diferente');
    }

    await db.execute(
      `UPDATE visitas_servicios
       SET fecha_inicio = ?,
           fecha_fin = ?,
           estado = 'reprogramada'
       WHERE id_visita = ?`,
      [inicio, fin, idVisita]
    );

    const nota =
      `Visita reprogramada. ` +
      `Horario anterior: ${visita.fecha_inicio}. ` +
      `Nuevo horario: ${inicio}. ` +
      `Duracion: ${duracion} minutos. ` +
      `Motivo: ${motivo}`;

    await db.execute(
      `INSERT INTO historial_servicios
       (fk_solicitud, fk_usuario,
        estado_anterior, estado_nuevo, observacion)
       VALUES (?, ?, ?, ?, ?)`,
      [
        id,
        req.usuario.id_usuario,
        solicitud.estado,
        solicitud.estado,
        nota
      ]
    );

    await db.execute(
      `UPDATE solicitudes_servicios
       SET actualizada_en = NOW()
       WHERE id = ?`,
      [id]
    );

    datosCorreo = solicitud;

    resultado = {
      id_visita: idVisita,
      fk_solicitud: id,
      fk_agente: solicitud.fk_agente,
      fecha_inicio: inicio,
      fecha_fin: fin,
      duracion,
      estado: 'reprogramada',
      estado_solicitud: 'visita confirmada'
    };

    await db.commit();

  } catch (e) {
    await db.rollback();
    throw e;

  } finally {
    db.release();
  }

  const notificaciones = await notificarVisita('reprogramada', {
    ...datosCorreo,
    ...resultado
  });

  res.json({
    success: true,
    data: resultado,
    notificaciones
  });
});


async function cerrarVisita(req, res, cancelar) {
  const id = validarId(req.params.id);
  const idVisita = validarId(req.params.idVisita);

  const motivo = String(req.body.motivo || '').trim();
  const observaciones = String(
    req.body.observaciones || ''
  ).trim();

  if (cancelar && (!motivo || motivo.length > 500)) {
    throw fallo('Indica un motivo de cancelacion valido');
  }

  if (!cancelar && !observaciones) {
    throw fallo('Registra el resultado de la visita');
  }

  if (observaciones.length > 1500) {
    throw fallo('Las observaciones son demasiado extensas');
  }

  const db = await pool.getConnection();

  let datosCorreo;

  const estadoVisita = cancelar
    ? 'cancelada'
    : 'realizada';

  const estadoSolicitud = cancelar
    ? 'pendiente de visita'
    : 'en atención';

  try {
    await db.query(
      'SET TRANSACTION ISOLATION LEVEL READ COMMITTED'
    );

    await db.beginTransaction();
    await bloquearAgenda(db);

    const solicitud = await solicitudVisible(
      req.usuario, id, db, true
    );

    if (solicitud.estado !== 'visita confirmada') {
      throw fallo('La solicitud no tiene una visita confirmada', 409);
    }

    const [[visita]] = await db.execute(
      `SELECT * FROM visitas_servicios
       WHERE id_visita = ?
         AND fk_solicitud = ?
       FOR UPDATE`,
      [idVisita, id]
    );

    if (!visita) {
      throw fallo('Visita no encontrada', 404);
    }

    if (!['programada','reprogramada'].includes(visita.estado)) {
      throw fallo('La visita ya fue cerrada', 409);
    }

    if (visita.fk_agente !== solicitud.fk_agente) {
      throw fallo('El responsable de la visita no coincide', 409);
    }

    if (!cancelar) {
      const inicio = Date.parse(
        String(visita.fecha_inicio).replace(' ', 'T') + '-05:00'
      );

      if (!Number.isFinite(inicio) || inicio > Date.now()) {
        throw fallo('La visita todavia no ha comenzado', 409);
      }
    }

    await db.execute(
      `UPDATE visitas_servicios
       SET estado = ?,
           motivo_cancelacion = ?
       WHERE id_visita = ?`,
      [
        estadoVisita,
        cancelar ? motivo : null,
        idVisita
      ]
    );

    await db.execute(
      `UPDATE solicitudes_servicios
       SET estado = ?
       WHERE id = ?`,
      [estadoSolicitud, id]
    );

    datosCorreo = {
      ...solicitud,
      fk_agente: visita.fk_agente,
      fecha_inicio: visita.fecha_inicio,
      fecha_fin: visita.fecha_fin
    };

    const nota = cancelar
      ? `Visita cancelada. Motivo: ${motivo}`
      : `Visita realizada. Resultado: ${observaciones}`;

    await db.execute(
      `INSERT INTO historial_servicios
       (fk_solicitud, fk_usuario,
        estado_anterior, estado_nuevo, observacion)
       VALUES (?, ?, ?, ?, ?)`,
      [
        id,
        req.usuario.id_usuario,
        solicitud.estado,
        estadoSolicitud,
        nota
      ]
    );

    await db.commit();

  } catch (e) {
    await db.rollback();
    throw e;

  } finally {
    db.release();
  }

  const notificaciones = cancelar
    ? await notificarVisita('cancelada', datosCorreo)
    : null;

  res.json({
    success: true,
    notificaciones,
    data: {
      id_visita: idVisita,
      fk_solicitud: id,
      estado: estadoVisita,
      estado_solicitud: estadoSolicitud
    }
  });
}

exports.cancelar = ejecutar(async (req, res) => {
  return cerrarVisita(req, res, true);
});

exports.finalizar = ejecutar(async (req, res) => {
  return cerrarVisita(req, res, false);
});
