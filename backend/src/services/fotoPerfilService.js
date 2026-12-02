const cloudinary = require('cloudinary').v2;
const multer = require('multer');
const crypto = require('node:crypto');
const pool = require('../config/db');
const { fallo } = require('../utils/errores');

const recibir = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 }
}).single('foto');

function configurar() {
  const cloud_name = process.env.CLOUDINARY_CLOUD_NAME;
  const api_key = process.env.CLOUDINARY_API_KEY;
  const api_secret = process.env.CLOUDINARY_API_SECRET;

  if (!cloud_name || !api_key || !api_secret)
    throw fallo('Almacenamiento no configurado', 503);

  cloudinary.config({ cloud_name, api_key, api_secret, secure: true });
}

function validar(buffer) {
  if (!Buffer.isBuffer(buffer)) return false;

  return (
    (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) ||
    buffer.slice(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
    (buffer.slice(0, 4).toString() === 'RIFF' &&
     buffer.slice(8, 12).toString() === 'WEBP')
  );
}

function entornoActual() {
  const entorno = process.env.CLOUDINARY_ENTORNO;

  if (!['pruebas', 'produccion'].includes(entorno))
    throw fallo('Entorno de almacenamiento no configurado', 503);

  return entorno;
}

async function borrar(publicId, id) {
  if (!publicId || !/^\d+$/.test(String(id))) return;

  try {
    const prefijo = `epresedi/${entornoActual()}/perfiles/${id}/`;

    if (!publicId.startsWith(prefijo)) return;

    if (!/^[a-f0-9]{32}$/.test(publicId.slice(prefijo.length))) return;

    configurar();

    const resultado = await cloudinary.uploader.destroy(publicId, {
      resource_type: 'image',
      invalidate: true
    });

    if (!['ok', 'not found'].includes(resultado?.result))
      console.warn('Limpieza de fotografia de perfil pendiente');

  } catch {
    console.error('No se pudo limpiar una fotografia de perfil');
  }
}
async function cambiar(id, archivo) {
  if (!validar(archivo?.buffer))
    throw fallo('Selecciona una imagen JPG, PNG o WebP valida');

  configurar();

  const publicId = `epresedi/${entornoActual()}/perfiles/${id}/${crypto.randomBytes(16).toString('hex')}`;

  let resultado;

  try {
    resultado = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream({
        public_id: publicId,
        resource_type: 'image',
        overwrite: false,
        transformation: [
          { width: 500, height: 500, crop: 'limit' },
          { quality: 'auto' }
        ]
      }, (error, data) => error ? reject(error) : resolve(data));

      stream.on('error', reject);
      stream.end(archivo.buffer);
    });
  } catch {
    throw fallo('No se pudo subir la fotografia', 502);
  }

  let db;
  let anterior;

  try {
    db = await pool.getConnection();
    await db.beginTransaction();

    const [[usuario]] = await db.execute(
      'SELECT foto_public_id FROM usuarios WHERE id_usuario = ? FOR UPDATE',
      [id]
    );

    if (!usuario) throw fallo('Usuario no encontrado', 404);

    anterior = usuario.foto_public_id;

    await db.execute(
      'UPDATE usuarios SET foto_url = ?, foto_public_id = ? WHERE id_usuario = ?',
      [resultado.secure_url, resultado.public_id, id]
    );

    await db.commit();
  } catch (error) {
    if (db) await db.rollback().catch(() => {});
    if (db) {
      db.release();
      db = null;
    }

    try {
      const [[referencias]] = await pool.execute(
        'SELECT COUNT(*) AS total FROM usuarios WHERE foto_public_id = ? OR foto_url = ?',
        [resultado.public_id, resultado.secure_url]
      );

      if (Number(referencias.total) === 0) {
        await borrar(resultado.public_id, id);
      }
    } catch {
      console.warn('Fotografia conservada por falta de confirmacion de MySQL');
    }
    throw error;
  } finally {
    if (db) db.release();
  }

  await borrar(anterior, id);
  return { foto_url: resultado.secure_url };
}

async function eliminar(id) {
  const db = await pool.getConnection();
  let anterior;

  try {
    await db.beginTransaction();

    const [[usuario]] = await db.execute(
      'SELECT foto_public_id FROM usuarios WHERE id_usuario = ? FOR UPDATE',
      [id]
    );

    if (!usuario) throw fallo('Usuario no encontrado', 404);

    anterior = usuario.foto_public_id;

    await db.execute(
      'UPDATE usuarios SET foto_url = NULL, foto_public_id = NULL WHERE id_usuario = ?',
      [id]
    );

    await db.commit();
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }

  await borrar(anterior, id);
  return { foto_url: null };
}

module.exports = { recibir, cambiar, eliminar };