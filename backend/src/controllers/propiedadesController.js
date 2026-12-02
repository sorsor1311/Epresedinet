const pool = require('../config/db');
const env = require('../config/env');
const { fallo, ejecutar } = require('../utils/errores');
const { adjuntarFotos } = require('../services/catalogoService');
const { auditar } = require('../services/auditoriaService');
const { recibir, guardarImagenes, borrarCargaFallida } = require('../middlewares/subida');

const ESTADOS = ['disponible', 'reservada', 'arrendada', 'vendida', 'inactiva'];
const EDITABLES = ['direccion', 'precio_venta', 'precio_arrendamiento', 'estado', 'fk_propietario', 'fk_tipo_propiedad', 'zona', 'habitaciones', 'banos', 'parqueaderos', 'area_m2', 'foto_url', 'descripcion'];
const esPersonal = u => !!u && ['Administrador', 'Agente'].includes(u.rol);

function validarEnlaceExterno(url) {
  let enlace;

  try {
    enlace = new URL(url);
  } catch {
    throw fallo('El enlace de la fotografia no es valido');
  }

  if (!['http:', 'https:'].includes(enlace.protocol))
    throw fallo('Utiliza un enlace HTTP o HTTPS');

  const host = enlace.hostname.toLowerCase();

  if (host === 'cloudinary.com' ||
      host.endsWith('.cloudinary.com') ||
      host.endsWith('.cloudinary.net')) {
    throw fallo('Las fotografias de Cloudinary deben cargarse desde el dispositivo');
  }
}
function validar(d, { completo = false } = {}) {
  const tiene = k => Object.hasOwn(d, k);
  if (d.foto_url && !String(d.foto_url).startsWith('/uploads/'))
    validarEnlaceExterno(d.foto_url);
  if (completo) for (const k of ['direccion', 'fk_propietario', 'fk_tipo_propiedad']) if (!d[k]) throw fallo(`El campo ${k} es obligatorio`);
  if (tiene('direccion') && !String(d.direccion || '').trim()) throw fallo('La dirección es obligatoria');
  for (const k of ['precio_venta', 'precio_arrendamiento']) if (tiene(k) && (!Number.isFinite(Number(d[k] ?? 0)) || Number(d[k] ?? 0) < 0)) throw fallo(`${k} debe ser un número mayor o igual a cero`);
  if (completo && d.estado !== 'inactiva' && !(Number(d.precio_venta) > 0 || Number(d.precio_arrendamiento) > 0)) throw fallo('Define un precio de venta, de arriendo o ambos');
  if (tiene('estado') && !ESTADOS.includes(String(d.estado).toLowerCase())) throw fallo('Estado de propiedad no válido');
  for (const k of ['fk_propietario', 'fk_tipo_propiedad']) if (tiene(k) && (!Number.isInteger(Number(d[k])) || Number(d[k]) <= 0)) throw fallo(`${k} debe ser un identificador positivo`);
  for (const k of ['habitaciones', 'banos', 'parqueaderos']) if (tiene(k) && d[k] != null && d[k] !== '' && (!Number.isInteger(Number(d[k])) || Number(d[k]) < 0)) throw fallo(`${k} debe ser un entero mayor o igual a cero`);
  if (tiene('area_m2') && d.area_m2 != null && d.area_m2 !== '' && (!Number.isFinite(Number(d.area_m2)) || Number(d.area_m2) <= 0)) throw fallo('El área debe ser positiva');
  if (d.foto_url && !/^(https?:\/\/|\/uploads\/)/i.test(d.foto_url)) throw fallo('La foto debe ser un enlace http(s)');
}

exports.configPublica = (_req, res) => res.json({ success: true, data: { alta_inmuebles_admin: env.altaInmueblesAdmin } });

exports.tipos = ejecutar(async (_req, res) => {
  const [filas] = await pool.query('SELECT id_tipo_propiedad, nombre FROM tipo_propiedades ORDER BY nombre');
  res.json({ success: true, data: filas });
});

// RF003: el público solo ve inmuebles disponibles; el personal ve todos los estados (RF017).
exports.listar = ejecutar(async (req, res) => {
  const staff = esPersonal(req.usuario);
  const [filas] = await pool.query(`SELECT p.*${staff ? ', pr.nombre AS propietario_nombre' : ''} FROM propiedades p
      ${staff ? 'LEFT JOIN propietarios pr ON pr.id_propietario = p.fk_propietario' : ''}
      ${staff ? '' : "WHERE p.estado = 'disponible'"} ORDER BY p.id_propiedad DESC LIMIT 500`);
  res.json({ success: true, data: await adjuntarFotos(filas) });
});

exports.obtener = ejecutar(async (req, res) => {
  const [filas] = await pool.query('SELECT * FROM propiedades WHERE id_propiedad = ?', [req.params.id]);
  if (!filas.length || (!esPersonal(req.usuario) && filas[0].estado !== 'disponible')) throw fallo('Inmueble no encontrado', 404);
  const dato = (await adjuntarFotos(filas))[0];
  if (esPersonal(req.usuario)) {   // el personal necesita los ids para poder quitar fotos
    const [ids] = await pool.query('SELECT id_foto, url FROM propiedad_fotos WHERE fk_propiedad = ? ORDER BY orden, id_foto', [req.params.id]);
    dato.fotos_ids = ids;
  }
  res.json({ success: true, data: dato });
});

// RF009: registro de inmuebles por el administrador.
exports.crear = ejecutar(async (req, res) => {
  validar(req.body, { completo: true });
  const d = req.body, campos = EDITABLES.filter(k => Object.hasOwn(d, k) && d[k] !== '' && d[k] !== undefined);
  const [r] = await pool.query(`INSERT INTO propiedades (${campos.map(() => '??').join(',')}) VALUES (${campos.map(() => '?').join(',')})`, [...campos, ...campos.map(k => d[k])]);
  await auditar(req.usuario, 'crear', 'propiedad', r.insertId, d.direccion);
  res.status(201).json({ success: true, data: { id_propiedad: r.insertId } });
});

exports.actualizar = ejecutar(async (req, res) => {
  validar(req.body);
  const campos = EDITABLES.filter(k => Object.hasOwn(req.body, k));
  if (!campos.length) throw fallo('No hay datos para actualizar');
  if (String(req.body.estado).toLowerCase() === 'disponible' || Object.hasOwn(req.body,'precio_venta') || Object.hasOwn(req.body,'precio_arrendamiento')) {
    const [[actual]] = await pool.execute('SELECT estado,precio_venta,precio_arrendamiento FROM propiedades WHERE id_propiedad=?',[req.params.id]);
    if (!actual) throw fallo('Inmueble no encontrado',404);
    const futuro = {...actual,...req.body};
    if (String(futuro.estado).toLowerCase() === 'disponible' && !(Number(futuro.precio_venta)>0 || Number(futuro.precio_arrendamiento)>0)) throw fallo('Define un precio antes de publicar');
  }
  const [r] = await pool.query(`UPDATE propiedades SET ${campos.map(() => '?? = ?').join(', ')} WHERE id_propiedad = ?`, [...campos.flatMap(k => [k, req.body[k] === '' ? null : req.body[k]]), req.params.id]);
  if (!r.affectedRows) throw fallo('Inmueble no encontrado', 404);
  await auditar(req.usuario, 'actualizar', 'propiedad', Number(req.params.id), campos.map(k => `${k}=${req.body[k]}`).join(', '));
  res.json({ success: true });
});

exports.eliminar = ejecutar(async (req, res) => {
  const id = req.params.id;
  const db = await pool.getConnection();
  let fotos = [];

  try {
    await db.beginTransaction();

    const [[p]] = await db.query(
      'SELECT id_propiedad FROM propiedades WHERE id_propiedad = ? FOR UPDATE',
      [id]
    );

    if (!p) throw fallo('Inmueble no encontrado', 404);

    [fotos] = await db.query(
      'SELECT url, public_id FROM propiedad_fotos WHERE fk_propiedad = ?',
      [id]
    );

    await db.query(
      'DELETE FROM propiedades WHERE id_propiedad = ?',
      [id]
    );

    await db.commit();
  } catch (error) {
    await db.rollback().catch(() => {});
    throw error;
  } finally {
    db.release();
  }

  for (const foto of fotos) {
    await limpiarFotoSinReferencias(foto);
  }

  await auditar(req.usuario, 'eliminar', 'propiedad', Number(id));

  res.json({ success: true });
});
exports.subirFotos = [
  (req, res, next) => recibir(req, res, e =>
    e ? next(fallo(e.code === 'LIMIT_FILE_SIZE'
      ? 'Cada foto debe pesar máximo 5 MB'
      : e.message)) : next()),
  ejecutar(async (req, res) => {
    const archivos = req.files || [];
    const externas = [...new Set(
      [].concat(req.body?.urls || [])
        .filter(u => typeof u === 'string' &&
          /^https?:\/\//i.test(u) && u.length <= 500)
    )];

    externas.forEach(validarEnlaceExterno);

    if (!archivos.length && !externas.length)
      throw fallo('Selecciona al menos una imagen');

    const id = req.params.id;

    const [[previa]] = await pool.query(
      'SELECT id_propiedad FROM propiedades WHERE id_propiedad = ?',
      [id]
    );

    if (!previa) throw fallo('Inmueble no encontrado', 404);

    const subidas = await guardarImagenes(archivos);
    let db;
    let urls = [];

    try {
      db = await pool.getConnection();
      await db.beginTransaction();

      const [[p]] = await db.query(
        'SELECT id_propiedad, foto_url FROM propiedades WHERE id_propiedad = ? FOR UPDATE',
        [id]
      );

      if (!p) throw fallo('Inmueble no encontrado', 404);

      const [existentes] = await db.query(
        'SELECT url, orden FROM propiedad_fotos WHERE fk_propiedad = ?',
        [id]
      );

      const conocidas = new Set([
        ...existentes.map(f => f.url),
        ...(p.foto_url ? [p.foto_url] : [])
      ]);

      const nuevas = [
        ...subidas,
        ...externas.map(url => ({ url, public_id: null }))
      ].filter(f => {
        if (conocidas.has(f.url)) return false;
        conocidas.add(f.url);
        return true;
      });

      if (conocidas.size > 10)
        throw fallo('Máximo diez fotografías por inmueble');

      let orden = Math.max(0, ...existentes.map(f => f.orden));

      for (const foto of nuevas) {
        await db.query(
          'INSERT INTO propiedad_fotos (fk_propiedad, url, orden, public_id) VALUES (?, ?, ?, ?)',
          [id, foto.url, ++orden, foto.public_id]
        );
      }

      urls = nuevas.map(f => f.url);

      if (!p.foto_url && urls.length) {
        await db.query(
          'UPDATE propiedades SET foto_url = ? WHERE id_propiedad = ?',
          [urls[0], id]
        );
      }

      await db.commit();
    } catch (error) {
      if (db) await db.rollback().catch(() => {});

      if (db) {
        db.release();
        db = null;
      }

      await Promise.allSettled(
        subidas.map(f => limpiarFotoSinReferencias(f))
      );

      throw error;
    } finally {
      if (db) db.release();
    }

    await auditar(req.usuario, 'fotos', 'propiedad',
      Number(id), `${urls.length} foto(s) agregadas`);

    res.status(201).json({ success: true, data: { urls } });
  })
];
async function limpiarFotoSinReferencias(foto) {
  try {
    const [[referencias]] = await pool.query(
      `SELECT (
        (SELECT COUNT(*) FROM propiedad_fotos WHERE url = ?)
        +
        (SELECT COUNT(*) FROM propiedades WHERE foto_url = ?)
      ) AS total`,
      [foto.url, foto.url]
    );

    if (Number(referencias.total) > 0) return;

    if (foto.public_id) {
      const resultado = await borrarCargaFallida(foto.public_id);

      if (!['ok', 'not found'].includes(resultado?.result)) {
        console.warn('Eliminacion de imagen pendiente:', foto.public_id);
      }
    }
  } catch (error) {
    console.error('Error de limpieza de fotografia:', error.code || 'CLEANUP_ERROR');
  }
}

exports.eliminarFoto = ejecutar(async (req, res) => {
  const db = await pool.getConnection();
  let foto;

  try {
    await db.beginTransaction();

    const [[p]] = await db.query(
      'SELECT id_propiedad FROM propiedades WHERE id_propiedad = ? FOR UPDATE',
      [req.params.id]
    );

    if (!p) throw fallo('Inmueble no encontrado', 404);

    const [[f]] = await db.query(
      'SELECT * FROM propiedad_fotos WHERE id_foto = ? AND fk_propiedad = ? FOR UPDATE',
      [req.params.idFoto, req.params.id]
    );

    if (!f) throw fallo('Foto no encontrada', 404);

    foto = f;

    await db.query(
      'DELETE FROM propiedad_fotos WHERE id_foto = ?',
      [f.id_foto]
    );

    const [[otra]] = await db.query(
      'SELECT url FROM propiedad_fotos WHERE fk_propiedad = ? ORDER BY orden, id_foto LIMIT 1',
      [req.params.id]
    );

    await db.query(
      'UPDATE propiedades SET foto_url = ? WHERE id_propiedad = ? AND foto_url = ?',
      [otra?.url ?? null, req.params.id, f.url]
    );

    await db.commit();
  } catch (error) {
    await db.rollback().catch(() => {});
    throw error;
  } finally {
    db.release();
  }

  await limpiarFotoSinReferencias(foto);

  await auditar(req.usuario, 'fotos', 'propiedad',
    Number(req.params.id), 'foto eliminada');

  res.json({ success: true });
});
// RF011 (apoyo): recomendaciones simples por tipo y presupuesto.
exports.recomendaciones = ejecutar(async (req, res) => {
  const presupuesto = Number(req.query.presupuesto), tipo = req.query.tipo ? Number(req.query.tipo) : null;
  if (!Number.isFinite(presupuesto) || presupuesto <= 0) throw fallo('Indica un presupuesto válido');
  const [filas] = await pool.query("SELECT * FROM propiedades WHERE estado = 'disponible'");
  const lista = filas.filter(p => tipo === null || p.fk_tipo_propiedad === tipo).map(p => {
    const precio = Number(p.precio_venta) || Number(p.precio_arrendamiento) || 0;
    return { ...p, puntaje: 40 + (precio > 0 && precio <= presupuesto ? 40 : 0) + (tipo !== null ? 20 : 0) };
  }).sort((a, b) => b.puntaje - a.puntaje).slice(0, 10);
  res.json({ success: true, data: await adjuntarFotos(lista) });
});
