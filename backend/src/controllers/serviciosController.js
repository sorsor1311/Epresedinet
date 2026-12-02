const { validarArchivos } = require('../middlewares/subidaPrivada');
const { guardarPrivados, eliminarPrivado, generarDescargaPrivada } = require('../services/archivosPrivadosService');
const { notificarServicio } = require('../services/notificacionesServicios');
const { bloquearAgenda } = require('../services/agendaService');
const pool = require('../config/db');
const { randomBytes } = require('crypto');
const { fallo, ejecutar } = require('../utils/errores');
const servicios = ["Administración de inmuebles","Arriendo (requisitos del proceso)","Compra y venta de inmuebles","Presupuesto de obra","Avalúos","Desenglobe","Escrituras","Sucesión","Certificado de libertad y tradición","Compraventa (trámite)","Reparaciones locativas","Plomería y reparaciones hidráulicas","Instalaciones y reparaciones eléctricas","Pintura y resanes","Reparación de puertas, ventanas y cerraduras","Adecuaciones y remodelaciones","Mantenimiento de techos, pisos y paredes","Reparaciones generales de infraestructura"];
const estados = ['pendiente', 'en atención', 'cerrada'];
const consultar = async (sql, params = []) => {
  try { return await pool.execute(sql, params); }
  catch (e) { if (e.code === 'ER_NO_SUCH_TABLE') throw fallo('El módulo de servicios aún no está habilitado', 503); throw e; }
};
exports.crear = ejecutar(async (req, res) => {
  const { servicio } = req.body;

  const nombre = String(req.body.nombre || '').trim();
  const correo = String(req.body.correo || '').trim().toLowerCase();
  const telefono = String(req.body.telefono || '').trim();
  const detalle = String(req.body.detalle || '').trim();

  const opcional = (campo, maximo) => {
    const valor = String(req.body[campo] || '').trim();
    if (valor.length > maximo)
      throw fallo('Revisa el campo ' + campo);
    return valor || null;
  };

  const tipoDocumento = opcional('tipo_documento', 30);
  const numeroDocumento = opcional('numero_documento', 30);
  const municipio = opcional('municipio', 100);
  const barrio = opcional('barrio', 100);
  const direccion = opcional('direccion', 250);
  const tipoInmueble = opcional('tipo_inmueble', 50);

  const requiereInmueble = new Set([
    'Administración de inmuebles',
    'Presupuesto de obra',
    'Avalúos',
    'Reparaciones locativas',
    'Plomería y reparaciones hidráulicas',
    'Instalaciones y reparaciones eléctricas',
    'Pintura y resanes',
    'Reparación de puertas, ventanas y cerraduras',
    'Adecuaciones y remodelaciones',
    'Mantenimiento de techos, pisos y paredes',
    'Reparaciones generales de infraestructura'
  ]);

  const tiposPermitidos = [
    'Casa', 'Apartamento', 'Local', 'Lote',
    'Oficina', 'Bodega', 'Otro'
  ];

  if (requiereInmueble.has(servicio)) {
    if (!municipio || !barrio || !direccion || !tipoInmueble) {
      throw fallo('Completa los datos de ubicación del inmueble');
    }
  }

  if (tipoInmueble && !tiposPermitidos.includes(tipoInmueble)) {
    throw fallo('Selecciona un tipo de inmueble válido');
  }

  if (
    !servicios.includes(servicio) ||
    !nombre ||
    nombre.length > 120 ||
    correo.length > 150 ||
    !/^\S+@\S+\.\S+$/.test(correo) ||
    !/^\d{10}$/.test(telefono) ||
    !detalle ||
    detalle.length > 1000
  ) {
    throw fallo('Revisa los datos de la solicitud');
  }

  if (req.body.consentimiento !== true && req.body.consentimiento !== 'true') {
    throw fallo('Debes autorizar el tratamiento de tus datos personales');
  }

  if (Boolean(tipoDocumento) !== Boolean(numeroDocumento)) {
    throw fallo('Completa el tipo y número de documento');
  }

  const codigo = 'SER-' + randomBytes(8)
    .toString('hex').toUpperCase();

  const archivos = validarArchivos(req.files);
  if (archivos.length && !servicios.slice(10).includes(servicio)) throw fallo('Adjuntos disponibles para mantenimiento');
  if (archivos.some(a => a.categoria !== 'fotografia')) throw fallo('Adjunta únicamente fotografías');
  const guardados = await guardarPrivados(archivos, 'servicios');
  let db, intentoCommit = false;
  try {
    db = await pool.getConnection();
    await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await db.beginTransaction();

    const [r] = await db.execute(
      `INSERT INTO solicitudes_servicios (
        codigo, servicio, nombre, correo,
        telefono, detalle, tipo_documento,
        numero_documento, municipio, barrio,
        direccion, tipo_inmueble,
        consentimiento, consentimiento_fecha
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,NOW())`,
      [
        codigo, servicio, nombre, correo,
        telefono, detalle, tipoDocumento,
        numeroDocumento, municipio, barrio,
        direccion, tipoInmueble
      ]
    );

    await db.execute(
      `INSERT INTO historial_servicios (
        fk_solicitud, estado_nuevo, observacion
      ) VALUES (?, 'pendiente', ?)`,
      [r.insertId, 'Solicitud recibida']
    );

    for (const a of guardados) await db.execute(
      'INSERT INTO servicio_archivos (fk_solicitud,categoria,public_id,resource_type,formato,nombre_original,bytes) VALUES (?,?,?,?,?,?,?)',
      [r.insertId,a.categoria,a.public_id,a.resource_type,a.formato,a.nombre_original,a.bytes]);
    intentoCommit = true;
    await db.commit();

    res.status(201).json({
      success: true,
      data: { codigo, estado: 'pendiente' }
    });

    void notificarServicio('recibida', {
      codigo, nombre, correo, servicio
    });

  } catch (e) {
    if (db) await db.rollback().catch(()=>{});
    if (!intentoCommit) await Promise.allSettled(guardados.map(a => eliminarPrivado(a)));
    throw e;
  } finally {
    if (db) db.release();
  }
});

async function asesorActual(usuario, db = pool) {
  if (usuario.rol === 'Administrador') return null;

  if (usuario.rol !== 'Agente')
    throw fallo('Acceso no autorizado', 403);

  const [[asesor]] = await db.execute(
    `SELECT id_agente FROM agentes
     WHERE fk_usuario = ? AND activo = 1`,
    [usuario.id_usuario]
  );

  if (!asesor)
    throw fallo('No tienes un perfil de asesor activo', 403);

  return asesor.id_agente;
}

exports.listar = ejecutar(async (req, res) => {
  const asesor = await asesorActual(req.usuario);

  const condiciones = [];
  const valores = [];

  if (asesor !== null) {
    condiciones.push('s.fk_agente = ?');
    valores.push(asesor);
  }

  const codigo = String(req.query.codigo || '')
    .trim().toUpperCase();

  const estado = String(req.query.estado || '').trim();
  const servicio = String(req.query.servicio || '').trim();

  if (codigo) {
    condiciones.push('s.codigo = ?');
    valores.push(codigo);
  }

  if (estado) {
    condiciones.push('s.estado = ?');
    valores.push(estado);
  }

  if (servicio) {
    condiciones.push('s.servicio = ?');
    valores.push(servicio);
  }

  const pagina = Number(req.query.pagina || 1);
  const limite = Number(req.query.limite || 50);

  if (
    !Number.isSafeInteger(pagina) ||
    pagina < 1 ||
    pagina > 1000000 ||
    !Number.isSafeInteger(limite) ||
    limite < 1 ||
    limite > 100
  ) {
    throw fallo('Paginación inválida');
  }

  const desplazamiento = (pagina - 1) * limite;

  const where = condiciones.length
    ? ' WHERE ' + condiciones.join(' AND ')
    : '';

  const [[conteo]] = await consultar(
    `SELECT COUNT(*) AS total
     FROM solicitudes_servicios s ${where}`,
    valores
  );

  const [filas] = await consultar(
    `SELECT
       s.id, s.codigo, s.servicio, s.nombre,
       s.correo, s.telefono, s.detalle,
       s.estado, s.creada_en, s.actualizada_en,
       s.fk_agente, s.municipio, s.barrio,
       s.direccion, s.tipo_inmueble,
       a.nombre AS asesor
     FROM solicitudes_servicios s
     LEFT JOIN agentes a
       ON a.id_agente = s.fk_agente
     ${where}
     ORDER BY s.id DESC
     LIMIT ${limite} OFFSET ${desplazamiento}`,
    valores
  );

  res.json({
    success: true,
    data: filas,
    paginacion: {
      pagina,
      limite,
      total: Number(conteo.total),
      paginas: Math.ceil(Number(conteo.total) / limite)
    }
  });
});

const transiciones = {
  'pendiente': ['en revisión', 'rechazada', 'cancelada'],
  'en revisión': ['en atención', 'rechazada', 'cancelada'],
  'en atención': ['pendiente de visita', 'en cotización', 'en ejecución', 'finalizada', 'rechazada', 'cancelada'],
  'pendiente de visita': ['en atención', 'cancelada'],
  'visita confirmada': [],
  'en cotización': ['en atención', 'en ejecución', 'rechazada', 'cancelada'],
  'en ejecución': ['finalizada', 'cancelada'],
  'finalizada': [],
  'rechazada': [],
  'cancelada': [],
  'cerrada': []
};

exports.estado = ejecutar(async (req, res) => {
  const id = Number(req.params.id);
  const estado = String(req.body.estado || '').trim();
  const observacion = String(req.body.observacion || '').trim();

  if (
    !Number.isSafeInteger(id) || id < 1 ||
    !Object.hasOwn(transiciones, estado) ||
    observacion.length > 2000
  ) {
    throw fallo('Revisa los datos de seguimiento');
  }

  const db = await pool.getConnection();

  try {
    await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await db.beginTransaction();
    await bloquearAgenda(db);

    const asesor = await asesorActual(req.usuario, db);

    const [[solicitud]] = await db.execute(
      `SELECT id, estado, fk_agente, codigo, nombre, correo, servicio
       FROM solicitudes_servicios
       WHERE id = ? FOR UPDATE`,
      [id]
    );

    if (
      !solicitud ||
      (asesor !== null && solicitud.fk_agente !== asesor)
    ) {
      throw fallo('Solicitud no encontrada', 404);
    }

    const terminales = [
      'cerrada', 'finalizada', 'rechazada', 'cancelada'
    ];

    if (terminales.includes(solicitud.estado)) {
      throw fallo('La solicitud ya está cerrada', 409);
    }

    const cambio = estado !== solicitud.estado;

    const [[oferta]] = await db.execute(
      `SELECT id_oferta, decision
       FROM ofertas_inmuebles
       WHERE fk_solicitud = ?
       FOR UPDATE`,
      [id]
    );

    if (oferta && cambio &&
        !['en revisión', 'en atención', 'pendiente de visita'].includes(estado)) {
      throw fallo(
        'Gestiona el ofrecimiento desde su proceso de evaluacion',
        409
      );
    }

    if (oferta && cambio && oferta.decision !== 'pendiente') {
      throw fallo('El ofrecimiento ya fue evaluado', 409);
    }

    if (
      cambio &&
      !transiciones[solicitud.estado]?.includes(estado)
    ) {
      throw fallo('Cambio de estado no permitido', 409);
    }

    if (!cambio && !observacion) {
      throw fallo('Escribe una observación');
    }

    if (
      cambio &&
      ['rechazada', 'cancelada'].includes(estado) &&
      !observacion
    ) {
      throw fallo('Debes indicar el motivo');
    }

    if (
      cambio &&
      !solicitud.fk_agente &&
      ['en atención', 'pendiente de visita', 'en cotización',
       'en ejecución', 'finalizada'].includes(estado)
    ) {
      throw fallo('Primero debes asignar un asesor', 409);
    }

    if (cambio) {
      const [[visita]] = await db.execute(
        `SELECT id_visita FROM visitas_servicios
         WHERE fk_solicitud = ?
           AND estado IN ('programada','reprogramada')
         LIMIT 1 FOR UPDATE`,
        [id]
      );

      if (visita) {
        throw fallo('Primero debes gestionar la visita activa', 409);
      }

      await db.execute(
        `UPDATE solicitudes_servicios
         SET estado = ? WHERE id = ?`,
        [estado, id]
      );
    }

    await db.execute(
      `INSERT INTO historial_servicios (
        fk_solicitud, fk_usuario,
        estado_anterior, estado_nuevo,
        observacion
      ) VALUES (?,?,?,?,?)`,
      [
        id,
        req.usuario.id_usuario,
        solicitud.estado,
        estado,
        observacion || null
      ]
    );

    await db.commit();

    res.json({
      success: true,
      data: { id, estado }
    });

    if (cambio && estado === 'finalizada') {
      void notificarServicio('finalizada', {
        id,
        codigo: solicitud.codigo,
        nombre: solicitud.nombre,
        correo: solicitud.correo,
        servicio: solicitud.servicio
      });
    }

  } catch (e) {
    await db.rollback();
    throw e;
  } finally {
    db.release();
  }
});

exports.asignar = ejecutar(async (req, res) => {
  if (req.usuario.rol !== 'Administrador')
    throw fallo('Acceso no autorizado', 403);

  const id = Number(req.params.id);
  const agente = Number(req.body.fk_agente);

  const observacion = String(
    req.body.observacion || ''
  ).trim();

  if (
    !Number.isSafeInteger(id) || id < 1 ||
    !Number.isSafeInteger(agente) || agente < 1 ||
    observacion.length > 1500
  ) {
    throw fallo('Revisa los datos de asignación');
  }

  const db = await pool.getConnection();

  try {
    await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await db.beginTransaction();
    await bloquearAgenda(db);

    const [[solicitud]] = await db.execute(
      `SELECT id, estado, fk_agente, codigo, nombre, correo, servicio
       FROM solicitudes_servicios
       WHERE id = ? FOR UPDATE`,
      [id]
    );

    if (!solicitud)
      throw fallo('Solicitud no encontrada', 404);

    if (['cerrada', 'finalizada', 'rechazada', 'cancelada']
        .includes(solicitud.estado)) {
      throw fallo('La solicitud ya está cerrada', 409);
    }

    const [[asesor]] = await db.execute(
      `SELECT id_agente, nombre
       FROM agentes
       WHERE id_agente = ?
         AND activo = 1
         AND fk_usuario IS NOT NULL
       FOR UPDATE`,
      [agente]
    );

    if (!asesor)
      throw fallo('Selecciona un asesor activo', 400);

    if (solicitud.fk_agente === agente) {
      await db.commit();
      return res.json({
        success: true,
        data: {
          fk_agente: agente,
          estado: solicitud.estado
        }
      });
    }

    const [[visita]] = await db.execute(
      `SELECT id_visita
       FROM visitas_servicios
       WHERE fk_solicitud = ?
         AND estado IN ('programada','reprogramada')
       LIMIT 1 FOR UPDATE`,
      [id]
    );

    if (visita) {
      throw fallo(
        'Gestiona la visita activa antes de reasignar',
        409
      );
    }

    const nuevoEstado = ['pendiente', 'en revisión']
      .includes(solicitud.estado)
      ? 'en atención'
      : solicitud.estado;

    const movimiento = solicitud.fk_agente
      ? 'Reasignación del asesor ID ' +
        solicitud.fk_agente + ' al asesor ID ' + agente
      : 'Asignación inicial al asesor ID ' + agente;

    const nota = movimiento + ': ' + asesor.nombre +
      (observacion ? '. ' + observacion : '');

    await db.execute(
      `UPDATE solicitudes_servicios
       SET fk_agente = ?, estado = ?
       WHERE id = ?`,
      [agente, nuevoEstado, id]
    );

    await db.execute(
      `INSERT INTO historial_servicios (
         fk_solicitud, fk_usuario,
         estado_anterior, estado_nuevo,
         observacion
       ) VALUES (?,?,?,?,?)`,
      [
        id,
        req.usuario.id_usuario,
        solicitud.estado,
        nuevoEstado,
        nota
      ]
    );

    await db.commit();

    res.json({
      success: true,
      data: {
        fk_agente: agente,
        asesor: asesor.nombre,
        estado: nuevoEstado
      }
    });

    void notificarServicio('asignada', {
      id,
      codigo: solicitud.codigo,
      servicio: solicitud.servicio,
      agente
    });

  } catch (e) {
    await db.rollback();
    throw e;
  } finally {
    db.release();
  }
});


exports.historial = ejecutar(async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id < 1)
    throw fallo('Solicitud inválida');

  const asesor = await asesorActual(req.usuario);

  const filtro = asesor === null
    ? ''
    : ' AND s.fk_agente = ?';

  const parametros = asesor === null
    ? [id]
    : [id, asesor];

  const [[solicitud]] = await consultar(
    `SELECT s.id FROM solicitudes_servicios s
     WHERE s.id = ? ${filtro}`,
    parametros
  );

  if (!solicitud)
    throw fallo('Solicitud no encontrada', 404);

  const [filas] = await consultar(
    `SELECT
       h.id_historial,
       h.estado_anterior,
       h.estado_nuevo,
       h.observacion,
       h.creada_en,
       COALESCE(u.nombre, u.usuario) AS responsable
     FROM historial_servicios h
     JOIN solicitudes_servicios s
       ON s.id = h.fk_solicitud
     LEFT JOIN usuarios u
       ON u.id_usuario = h.fk_usuario
     WHERE s.id = ? ${filtro}
     ORDER BY h.id_historial DESC
     LIMIT 200`,
    parametros
  );

  res.json({
    success: true,
    data: filas
  });
});

exports.consultarPorCodigo = ejecutar(async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const codigo = String(req.body.codigo || '')
    .trim().toUpperCase();

  if (!/^SER-[A-F0-9]{16}$/.test(codigo))
    throw fallo('Código de solicitud inválido');

  const [[solicitud]] = await consultar(
    `SELECT codigo, estado, creada_en, actualizada_en
     FROM solicitudes_servicios
     WHERE codigo = ?`,
    [codigo]
  );

  if (!solicitud)
    throw fallo('Solicitud no encontrada', 404);

  res.json({
    success: true,
    data: solicitud
  });
});

exports.descargarArchivo = ejecutar(async (req, res) => {
  const id = Number(req.params.id);
  const idArchivo = Number(req.params.idArchivo);

  if (!Number.isSafeInteger(id) || id < 1 ||
      !Number.isSafeInteger(idArchivo) || idArchivo < 1) {
    throw fallo('Identificador invalido');
  }

  const valores = [id, idArchivo];
  let filtro = '';

  if (req.usuario.rol === 'Agente') {
    filtro = ` AND EXISTS (
      SELECT 1 FROM agentes a
      WHERE a.id_agente = s.fk_agente
        AND a.fk_usuario = ?
        AND a.activo = 1
    )`;

    valores.push(req.usuario.id_usuario);

  } else if (req.usuario.rol !== 'Administrador') {
    throw fallo('Acceso no autorizado', 403);
  }

  const [[archivo]] = await pool.execute(
    `SELECT ar.*
     FROM servicio_archivos ar
     JOIN solicitudes_servicios s
       ON s.id = ar.fk_solicitud
     WHERE s.id = ?
       AND ar.id_archivo = ? ${filtro}`,
    valores
  );

  if (!archivo) {
    throw fallo('Archivo no encontrado', 404);
  }

  const enlace = generarDescargaPrivada(archivo);

  let respuesta;

  try {
    respuesta = await fetch(enlace, {
      signal: AbortSignal.timeout(20000),
      cache: 'no-store'
    });
  } catch {
    throw fallo('Almacenamiento no disponible', 502);
  }

  if (!respuesta.ok) {
    await respuesta.body?.cancel();
    throw fallo('No fue posible recuperar el archivo', 502);
  }

  const esperado = Number(archivo.bytes);
  const partes = [];
  let total = 0;
  try {
    if (!Number.isSafeInteger(esperado) || esperado < 1 || esperado > 5 * 1024 * 1024) throw Error('Tamaño inválido');
    for await (const parte of respuesta.body) {
      total += parte.length;
      if (total > esperado) throw Error('Tamaño excedido');
      partes.push(Buffer.from(parte));
    }
    if (total !== esperado) throw Error('Tamaño incorrecto');
  } catch {
    await respuesta.body?.cancel().catch(()=>{});
    throw fallo('No fue posible recuperar el archivo completo', 502);
  }
  const contenido = Buffer.concat(partes, total);

  res.set({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Type': 'application/octet-stream'
  });

  res.attachment(
    'archivo-' + idArchivo + '.' + archivo.formato
  );

  res.type('application/octet-stream');
  res.send(contenido);
});

exports.archivos = ejecutar(async (req,res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw fallo('Identificador inválido');
  const asesor = await asesorActual(req.usuario);
  const filtro = asesor === null ? '' : ' AND s.fk_agente = ?';
  const valores = asesor === null ? [id] : [id,asesor];
  const [[s]] = await pool.execute('SELECT s.id FROM solicitudes_servicios s WHERE s.id = ?'+filtro,valores);
  if (!s) throw fallo('Solicitud no encontrada',404);
  const [archivos] = await pool.execute('SELECT ar.id_archivo,ar.nombre_original,ar.formato,ar.bytes FROM servicio_archivos ar JOIN solicitudes_servicios s ON s.id=ar.fk_solicitud WHERE s.id = ?'+filtro,valores);
  res.set('Cache-Control','private, no-store').json({success:true,data:archivos});
});
