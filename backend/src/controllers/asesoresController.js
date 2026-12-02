/** Registro y disponibilidad de asesores (RF013, RF014). */
const pool = require('../config/db');
const { fallo, ejecutar, telefonoValido } = require('../utils/errores');
const { DURACION_MIN, aMinutos, bloquearAgenda } = require('../services/agendaService');
const { crearCuenta } = require('../services/usuariosService');
const { agenteDe } = require('../services/citasService');
const { auditar } = require('../services/auditoriaService');

exports.crear = ejecutar(async (req, res) => {
  const { usuario, correo, password, nombre, telefono } = req.body;
  const cuenta = await crearCuenta({ rol: 'Agente', usuario, correo, password, nombre, telefono });
  await auditar(req.usuario, 'crear', 'asesor', cuenta.id_perfil, nombre);
  res.status(201).json({ success: true, data: { id_agente: cuenta.id_perfil, vinculado: cuenta.vinculado } });
});

exports.actualizar = ejecutar(async (req, res) => {
  const { nombre, telefono } = req.body;
  if (!String(nombre || '').trim() || !telefonoValido(telefono)) throw fallo('Indica nombre y un teléfono de 10 dígitos');
  const [r] = await pool.execute('UPDATE agentes SET nombre = ?, telefono = ? WHERE id_agente = ?', [nombre.trim(), telefono, req.params.id]);
  if (!r.affectedRows) throw fallo('Asesor no encontrado', 404);
  await auditar(req.usuario, 'actualizar', 'asesor', Number(req.params.id), nombre);
  res.json({ success: true });
});

exports.detalle = ejecutar(async (req, res) => {
  const propio = await agenteDe(req.usuario);
  const [filas] = await pool.query(`SELECT a.id_agente, a.nombre, a.telefono, a.activo, a.correo,
      (SELECT COUNT(*) FROM solicitudes_contacto s WHERE s.fk_agente = a.id_agente AND s.estado IN ('programada','reprogramada') AND s.fecha_contacto >= NOW()) AS citas_pendientes,
      (SELECT COUNT(*) FROM solicitudes_contacto s WHERE s.fk_agente = a.id_agente AND s.estado = 'atendida') AS citas_atendidas
    FROM agentes a ${propio ? 'WHERE a.id_agente = ?' : ''} ORDER BY a.nombre`, propio ? [propio] : []);
  res.json({ success: true, data: filas });
});

exports.horarios = ejecutar(async (req, res) => {
  const propio = await agenteDe(req.usuario);
  const [filas] = await pool.query(`SELECT h.id_horario, h.fk_agente, a.nombre, h.dia_semana, TIME_FORMAT(h.hora_inicio,'%H:%i') AS hora_inicio, TIME_FORMAT(h.hora_fin,'%H:%i') AS hora_fin
    FROM horarios_asesor h JOIN agentes a ON a.id_agente = h.fk_agente ${propio ? 'WHERE h.fk_agente = ?' : ''} ORDER BY a.nombre, h.dia_semana, h.hora_inicio`, propio ? [propio] : []);
  res.json({ success: true, data: filas });
});

async function modificarAgenda(accion) {
  const db = await pool.getConnection();

  try {
    await db.query(
      'SET TRANSACTION ISOLATION LEVEL READ COMMITTED'
    );

    await db.beginTransaction();
    await bloquearAgenda(db);

    const resultado = await accion(db);

    await db.commit();

    return resultado;

  } catch (e) {
    await db.rollback();
    throw e;

  } finally {
    db.release();
  }
}

async function compromisos(db, agente) {
  const [filas] = await db.execute(
    `SELECT fecha_contacto AS inicio,
            DATE_ADD(fecha_contacto, INTERVAL 60 MINUTE) AS fin
     FROM solicitudes_contacto
     WHERE fk_agente = ?
       AND estado IN ('programada','reprogramada')

     UNION ALL

     SELECT fecha AS inicio,
            DATE_ADD(fecha, INTERVAL 60 MINUTE) AS fin
     FROM visitas
     WHERE fk_agente = ?

     UNION ALL

     SELECT fecha_inicio AS inicio, fecha_fin AS fin
     FROM visitas_servicios
     WHERE fk_agente = ?
       AND estado IN ('programada','reprogramada')`,
    [agente, agente, agente]
  );

  return filas.filter(fila =>
    Date.parse(
      String(fila.fin).replace(' ', 'T') + '-05:00'
    ) > Date.now()
  );
}

exports.agregarHorario = ejecutar(async (req, res) => {
  const agente = Number(req.body.fk_agente);
  const dia = Number(req.body.dia_semana);
  const inicio = String(req.body.hora_inicio || '');
  const fin = String(req.body.hora_fin || '');

  const horaValida = valor =>
    /^([01]\d|2[0-3]):[0-5]\d$/.test(valor);

  if (
    !Number.isSafeInteger(agente) ||
    agente < 1 ||
    !Number.isInteger(dia) ||
    dia < 0 || dia > 6 ||
    !horaValida(inicio) ||
    !horaValida(fin) ||
    inicio >= fin
  ) {
    throw fallo('Horario invalido');
  }

  if (aMinutos(fin) - aMinutos(inicio) < DURACION_MIN) {
    throw fallo(
      `La franja debe durar al menos ${DURACION_MIN} minutos`
    );
  }

  const id = await modificarAgenda(async db => {
    const [[asesor]] = await db.execute(
      'SELECT id_agente FROM agentes WHERE id_agente = ?',
      [agente]
    );

    if (!asesor) {
      throw fallo('Asesor no encontrado', 404);
    }

    const [[cruce]] = await db.execute(
      `SELECT id_horario
       FROM horarios_asesor
       WHERE fk_agente = ?
         AND dia_semana = ?
         AND activo = 1
         AND hora_inicio < ?
         AND hora_fin > ?`,
      [agente, dia, fin, inicio]
    );

    if (cruce) {
      throw fallo(
        'La franja se cruza con otra ya registrada',
        409
      );
    }

    const [r] = await db.execute(
      `INSERT INTO horarios_asesor
       (fk_agente, dia_semana, hora_inicio, hora_fin)
       VALUES (?,?,?,?)`,
      [agente, dia, inicio, fin]
    );

    return r.insertId;
  });

  await auditar(
    req.usuario,
    'horario',
    'asesor',
    agente,
    `Dia ${dia}: ${inicio}-${fin}`
  );

  res.status(201).json({
    success: true,
    data: { id_horario: id }
  });
});

exports.quitarHorario = ejecutar(async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id < 1) {
    throw fallo('Horario invalido');
  }

  const agente = await modificarAgenda(async db => {
    const [[horario]] = await db.execute(
      `SELECT * FROM horarios_asesor
       WHERE id_horario = ? FOR UPDATE`,
      [id]
    );

    if (!horario) {
      throw fallo('Horario no encontrado', 404);
    }

    const pendientes = await compromisos(
      db, horario.fk_agente
    );

    const [alternativos] = await db.execute(
      `SELECT hora_inicio, hora_fin
       FROM horarios_asesor
       WHERE fk_agente = ?
         AND dia_semana = ?
         AND activo = 1
         AND id_horario <> ?`,
      [horario.fk_agente, horario.dia_semana, id]
    );

    const afectados = pendientes.some(evento => {
      const fecha = String(evento.inicio).slice(0, 10);

      const dia = new Date(
        fecha + 'T00:00:00Z'
      ).getUTCDay();

      if (dia !== Number(horario.dia_semana)) {
        return false;
      }

      const inicio = aMinutos(
        String(evento.inicio).slice(11, 16)
      );

      const fin = aMinutos(
        String(evento.fin).slice(11, 16)
      );

      const pertenece =
        inicio >= aMinutos(horario.hora_inicio) &&
        fin <= aMinutos(horario.hora_fin);

      const tieneAlternativa = alternativos.some(h =>
        inicio >= aMinutos(h.hora_inicio) &&
        fin <= aMinutos(h.hora_fin)
      );

      return pertenece && !tieneAlternativa;
    });

    if (Number(horario.activo) === 1 && afectados) {
      throw fallo(
        'No puedes eliminar este horario porque tiene citas o visitas pendientes',
        409
      );
    }

    await db.execute(
      'DELETE FROM horarios_asesor WHERE id_horario = ?',
      [id]
    );

    return horario.fk_agente;
  });

  await auditar(
    req.usuario,
    'horario',
    'asesor',
    agente,
    `Franja ${id} eliminada`
  );

  res.json({ success: true });
});

exports.cambiarActivo = ejecutar(async (req, res) => {
  const agente = Number(req.params.id);
  const activo = req.body.activo;

  if (
    !Number.isSafeInteger(agente) ||
    agente < 1 ||
    typeof activo !== 'boolean'
  ) {
    throw fallo('Datos invalidos');
  }

  await modificarAgenda(async db => {
    const [[asesor]] = await db.execute(
      'SELECT id_agente FROM agentes WHERE id_agente = ?',
      [agente]
    );

    if (!asesor) {
      throw fallo('Asesor no encontrado', 404);
    }

    if (!activo) {
      const pendientes = await compromisos(db, agente);

      if (pendientes.length) {
        throw fallo(
          'El asesor tiene citas o visitas pendientes. Gestiona estos compromisos antes de desactivarlo.',
          409
        );
      }

      const [[solicitudes]] = await db.execute(
        `SELECT COUNT(*) AS total
         FROM solicitudes_servicios
         WHERE fk_agente = ?
           AND estado NOT IN (
             'cerrada','finalizada','rechazada','cancelada'
           )`,
        [agente]
      );

      if (Number(solicitudes.total) > 0) {
        throw fallo(
          'El asesor tiene solicitudes pendientes. Reasignalas antes de desactivarlo.',
          409
        );
      }

      const [[visitas]] = await db.execute(
        `SELECT COUNT(*) AS total
         FROM visitas_servicios
         WHERE fk_agente = ?
           AND estado IN ('programada','reprogramada')`,
        [agente]
      );

      if (Number(visitas.total) > 0) {
        throw fallo(
          'El asesor tiene visitas sin cerrar.',
          409
        );
      }
    }

    await db.execute(
      'UPDATE agentes SET activo = ? WHERE id_agente = ?',
      [activo ? 1 : 0, agente]
    );
  });

  await auditar(
    req.usuario,
    activo ? 'activar' : 'desactivar',
    'asesor',
    agente
  );

  res.json({ success: true });
});
