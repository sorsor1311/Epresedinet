const { validarArchivos } = require('../middlewares/subidaPrivada');
const {
  guardarPrivados,
  eliminarPrivado,
  generarDescargaPrivada
} = require('../services/archivosPrivadosService');
const pool = require('../config/db');
const { randomBytes } = require('crypto');
const { fallo, ejecutar } = require('../utils/errores');
const { notificarServicio } = require('../services/notificacionesServicios');

exports.crear = ejecutar(async (req, res) => {
  const texto = (campo, maximo) => {
    if (typeof req.body[campo] !== 'string') {
      throw fallo('Revisa el campo ' + campo);
    }

    const valor = req.body[campo].trim();

    if (!valor || valor.length > maximo) {
      throw fallo('Revisa el campo ' + campo);
    }

    return valor;
  };

  const numero = (campo, maximo, entero = false, minimo = 0) => {
    const valor = req.body[campo];

    if (valor == null ||
        (typeof valor === 'string' && valor.trim() === '')) {
      return null;
    }

    if (!['number', 'string'].includes(typeof valor)) {
      throw fallo('Revisa el campo ' + campo);
    }

    const n = Number(valor);

    if (!Number.isFinite(n) ||
        n < minimo || n > maximo ||
        (entero && !Number.isInteger(n))) {
      throw fallo('Revisa el campo ' + campo);
    }

    return n;
  };

  const nombre = texto('nombre', 100);
  const correo = texto('correo', 150).toLowerCase();
  const telefono = texto('telefono', 10);
  const municipio = texto('municipio', 100);
  const barrio = texto('barrio', 100);
  const direccion = texto('direccion', 250);
  const detalle = texto('detalle', 1000);
  const modalidad = texto('modalidad', 20);

  const tipo = numero(
    'fk_tipo_propiedad', 2147483647, true, 1
  );

  const area = numero('area_m2', 99999999.99, false, 0.01);
  const habitaciones = numero('habitaciones', 1000, true);
  const banos = numero('banos', 1000, true);
  const parqueaderos = numero('parqueaderos', 1000, true);
  const precio = numero('precio_esperado', 999999999999.99);

  if (!/^\S+@\S+\.\S+$/.test(correo) ||
      !/^\d{10}$/.test(telefono)) {
    throw fallo('Revisa tus datos de contacto');
  }

  if (!['venta', 'arriendo', 'administracion'].includes(modalidad)) {
    throw fallo('Selecciona una modalidad valida');
  }

  if (!tipo) {
    throw fallo('Selecciona el tipo de inmueble');
  }

  if (req.body.consentimiento !== true &&
      !(req.is('multipart/form-data') &&
        req.body.consentimiento === 'true')) {
    throw fallo('Debes autorizar el tratamiento de datos personales');
  }

  const codigo = 'SER-' + randomBytes(8)
    .toString('hex').toUpperCase();

  const servicio = 'Ofrecimiento de inmueble';
  const archivos = validarArchivos(req.files || {});

  const [[tipoExistente]] = await pool.execute(
    'SELECT id_tipo_propiedad FROM tipo_propiedades WHERE id_tipo_propiedad = ?',
    [tipo]
  );

  if (!tipoExistente) {
    throw fallo('Tipo de inmueble no encontrado');
  }

  const guardados = await guardarPrivados(archivos);

  let db;
  let confirmado = false;
  let commitIntentado = false;

  try {
    db = await pool.getConnection();
    await db.beginTransaction();

    const [[tipoInmueble]] = await db.execute(
      `SELECT nombre FROM tipo_propiedades
       WHERE id_tipo_propiedad = ?`,
      [tipo]
    );

    if (!tipoInmueble) {
      throw fallo('Tipo de inmueble no encontrado');
    }

    const [solicitud] = await db.execute(
      `INSERT INTO solicitudes_servicios (
        codigo, servicio, nombre, correo,
        telefono, detalle, municipio, barrio,
        direccion, tipo_inmueble,
        consentimiento, consentimiento_fecha
      ) VALUES (?,?,?,?,?,?,?,?,?,?,1,NOW())`,
      [
        codigo, servicio, nombre, correo,
        telefono, detalle, municipio, barrio,
        direccion, tipoInmueble.nombre
      ]
    );

    const [oferta] = await db.execute(
      `INSERT INTO ofertas_inmuebles (
        fk_solicitud, modalidad, fk_tipo_propiedad,
        area_m2, habitaciones, banos,
        parqueaderos, precio_esperado
      ) VALUES (?,?,?,?,?,?,?,?)`,
      [
        solicitud.insertId, modalidad, tipo,
        area, habitaciones, banos,
        parqueaderos, precio
      ]
    );

    await db.execute(
      `INSERT INTO historial_servicios (
        fk_solicitud, estado_nuevo, observacion
      ) VALUES (?, 'pendiente', ?)`,
      [solicitud.insertId, 'Ofrecimiento de inmueble recibido']
    );

    for (const archivo of guardados) {
      await db.execute(
        `INSERT INTO oferta_archivos (
          fk_oferta, categoria, public_id,
          resource_type, formato,
          nombre_original, bytes
        ) VALUES (?,?,?,?,?,?,?)`,
        [
          oferta.insertId,
          archivo.categoria,
          archivo.public_id,
          archivo.resource_type,
          archivo.formato,
          archivo.nombre_original,
          archivo.bytes
        ]
      );
    }

    commitIntentado = true;
    await db.commit();
    confirmado = true;

  } catch (e) {
    if (db) {
      await db.rollback().catch(() => {});
      db.release();
      db = null;
    }

    if (!confirmado && !commitIntentado) {
      for (const archivo of guardados) {
        try {
          const [[referencia]] = await pool.execute(
            'SELECT id_archivo FROM oferta_archivos WHERE public_id = ?',
            [archivo.public_id]
          );

          if (!referencia) {
            await eliminarPrivado(archivo);
          }
        } catch {
          console.error('Archivo privado pendiente de reconciliacion');
        }
      }
    }

    throw e;
  } finally {
    if (db) db.release();
  }

  res.status(201).json({
    success: true,
    data: {
      codigo,
      estado: 'pendiente'
    }
  });

  void notificarServicio('recibida', {
    codigo, nombre, correo, servicio
  });
});

exports.obtener = ejecutar(async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isSafeInteger(id) || id < 1) {
    throw fallo('Identificador invalido');
  }

  const valores = [id];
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

  const [[oferta]] = await pool.execute(
    `SELECT o.*, t.nombre AS tipo_nombre,
            s.codigo, s.estado, s.fk_agente
     FROM ofertas_inmuebles o
     JOIN solicitudes_servicios s
       ON s.id = o.fk_solicitud
     JOIN tipo_propiedades t
       ON t.id_tipo_propiedad = o.fk_tipo_propiedad
     WHERE o.fk_solicitud = ? ${filtro}`,
    valores
  );

  if (!oferta) {
    throw fallo('Ofrecimiento no encontrado', 404);
  }

  res.set('Cache-Control', 'no-store');

  const [archivos] = await pool.execute(
    `SELECT id_archivo, categoria, formato,
            nombre_original, bytes, creada_en
     FROM oferta_archivos
     WHERE fk_oferta = ?
     ORDER BY categoria, id_archivo`,
    [oferta.id_oferta]
  );

  res.json({
    success: true,
    data: {
      ...oferta,
      archivos
    }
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
     FROM oferta_archivos ar
     JOIN ofertas_inmuebles o
       ON o.id_oferta = ar.fk_oferta
     JOIN solicitudes_servicios s
       ON s.id = o.fk_solicitud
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

exports.decidir = ejecutar(async (req, res) => {
  if (req.usuario.rol !== 'Administrador') throw fallo('Acceso no autorizado', 403);
  const id = Number(req.params.id);
  const { decision, motivo } = req.body;
  if (!Number.isSafeInteger(id) || id < 1 || !['aprobada','rechazada'].includes(decision) || typeof motivo !== 'string' || !motivo.trim() || motivo.trim().length > 1900) throw fallo('Revisa la decisión y su motivo');
  const db = await pool.getConnection();
  let solicitud;
  try {
    await db.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await db.beginTransaction();
    await require('../services/agendaService').bloquearAgenda(db);
    [[solicitud]] = await db.execute('SELECT * FROM solicitudes_servicios WHERE id = ? FOR UPDATE', [id]);
    const [[o]] = await db.execute('SELECT * FROM ofertas_inmuebles WHERE fk_solicitud = ? FOR UPDATE', [id]);
    if (!solicitud || !o) throw fallo('Ofrecimiento no encontrado', 404);
    if (o.decision !== 'pendiente' || !['en atención','pendiente de visita'].includes(solicitud.estado)) throw fallo('El ofrecimiento no admite una decisión', 409);
    const [visitas] = await db.execute('SELECT estado FROM visitas_servicios WHERE fk_solicitud = ? FOR UPDATE', [id]);
    if (!visitas.some(v => v.estado === 'realizada') || visitas.some(v => ['programada','reprogramada'].includes(v.estado))) throw fallo('Debes completar la evaluación presencial antes de decidir', 409);
    const estado = decision === 'aprobada' ? 'finalizada' : 'rechazada';
    await db.execute('UPDATE ofertas_inmuebles SET decision=?, motivo_decision=?, fk_usuario_decision=?, fecha_decision=NOW() WHERE id_oferta=?', [decision,motivo.trim(),req.usuario.id_usuario,o.id_oferta]);
    await db.execute('UPDATE solicitudes_servicios SET estado=? WHERE id=?', [estado,id]);
    await db.execute('INSERT INTO historial_servicios (fk_solicitud,fk_usuario,estado_anterior,estado_nuevo,observacion) VALUES (?,?,?,?,?)', [id,req.usuario.id_usuario,solicitud.estado,estado,`Oferta ${decision}: ${motivo.trim()}`]);
    await db.commit();
  } catch(e) { await db.rollback().catch(()=>{}); throw e; } finally { db.release(); }
  res.json({success:true,data:{decision}});
  void notificarServicio(decision === 'aprobada' ? 'oferta_aprobada' : 'oferta_rechazada', solicitud);
});

exports.formalizar = ejecutar(async (req,res) => {
  if (req.usuario.rol !== 'Administrador') throw fallo('Acceso no autorizado',403);
  const id = Number(req.params.id);
  const propietario = req.body.id_propietario == null ? null : Number(req.body.id_propietario);
  const direccion = typeof req.body.direccion === 'string' ? req.body.direccion.trim() : '';
  if (!Number.isSafeInteger(id) || id < 1 || (propietario !== null && (!Number.isSafeInteger(propietario) || propietario < 1)) || !direccion || direccion.length > 150) throw fallo('Revisa los datos de formalización');
  const db = await pool.getConnection();
  let resultado;
  try {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await db.beginTransaction();
    const [[s]] = await db.execute('SELECT * FROM solicitudes_servicios WHERE id=? FOR UPDATE',[id]);
    const [[o]] = await db.execute('SELECT * FROM ofertas_inmuebles WHERE fk_solicitud=? FOR UPDATE',[id]);
    if (!s || !o) throw fallo('Ofrecimiento no encontrado',404);
    if (o.decision !== 'aprobada' || o.fk_propiedad || o.fk_propietario) throw fallo('El ofrecimiento no está disponible para formalizar',409);
    let dueño = propietario;
    if (dueño !== null) {
      const [[p]] = await db.execute('SELECT id_propietario FROM propietarios WHERE id_propietario=? FOR UPDATE',[dueño]);
      if (!p) throw fallo('Propietario no encontrado',404);
    } else {
      const [previos] = await db.execute('SELECT id_propietario FROM propietarios WHERE correo=? FOR UPDATE',[s.correo]);
      if (previos.length) throw fallo('Ya existe un propietario con ese correo. Selecciona el registro existente.',409);
      const [p] = await db.execute('INSERT INTO propietarios (nombre,telefono,correo) VALUES (?,?,?)',[s.nombre,s.telefono,s.correo]);
      dueño = p.insertId;
    }
    const [p] = await db.execute(`INSERT INTO propiedades (direccion,zona,estado,fk_propietario,fk_tipo_propiedad,area_m2,habitaciones,banos,parqueaderos,precio_venta,precio_arrendamiento,descripcion) VALUES (?,?,'inactiva',?,?,?,?,?,?,?,?,?)`,[direccion,`${s.barrio}, ${s.municipio}`.slice(0,120),dueño,o.fk_tipo_propiedad,o.area_m2,o.habitaciones,o.banos,o.parqueaderos,o.modalidad==='venta' ? o.precio_esperado || 0 : 0,o.modalidad==='arriendo' ? o.precio_esperado || 0 : 0,s.detalle]);
    await db.execute('UPDATE ofertas_inmuebles SET fk_propietario=?,fk_propiedad=? WHERE id_oferta=?',[dueño,p.insertId,o.id_oferta]);
    await db.execute('INSERT INTO historial_servicios (fk_solicitud,fk_usuario,estado_anterior,estado_nuevo,observacion) VALUES (?,?,?,?,?)',[id,req.usuario.id_usuario,s.estado,s.estado,`Propietario ${dueño} vinculado. Inmueble ${p.insertId} creado como inactivo.`]);
    resultado={id_propietario:dueño,id_propiedad:p.insertId};
    await db.commit();
  } catch(e) { await db.rollback().catch(()=>{}); throw e; } finally { db.release(); }
  res.status(201).json({success:true,data:resultado});
});
