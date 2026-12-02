const multer = require('multer');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const env = require('../config/env');
const cloudinary = require('cloudinary').v2;
const { fallo } = require('../utils/errores');

const FIRMAS = [
  { ext: '.jpg', ok: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: '.png', ok: b => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: '.webp', ok: b => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' }
];

const recibir = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 10
  }
}).array('fotos', 10);

function configurarCloudinary() {
  const cloud_name = process.env.CLOUDINARY_CLOUD_NAME;
  const api_key = process.env.CLOUDINARY_API_KEY;
  const api_secret = process.env.CLOUDINARY_API_SECRET;

  if (!cloud_name || !api_key || !api_secret) {
    throw fallo('El almacenamiento de imagenes no esta configurado', 503);
  }

  cloudinary.config({
    cloud_name,
    api_key,
    api_secret,
    secure: true
  });
}

async function guardarImagenes(archivos = []) {
  if (!archivos.length) return [];

  for (const archivo of archivos) {
    if (!FIRMAS.some(f => f.ok(archivo.buffer))) {
      throw fallo('Selecciona imagenes validas JPG, PNG o WebP');
    }
  }

  configurarCloudinary();

  const resultados = [];

  try {
    for (const archivo of archivos) {
      const entorno = process.env.CLOUDINARY_ENTORNO;
      if (!['pruebas', 'produccion'].includes(entorno))
        throw fallo('Entorno de almacenamiento no configurado', 503);

      const publicId = `epresedi/${entorno}/propiedades/` +
        crypto.randomBytes(16).toString('hex');

      const resultado = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({
          public_id: publicId,
          resource_type: 'image',
          overwrite: false
        }, (error, data) => {
          if (error) reject(error);
          else resolve(data);
        });

        stream.on('error', reject);
        stream.end(archivo.buffer);
      });

      resultados.push(resultado);
    }

    return resultados.map(r => ({
      url: r.secure_url,
      public_id: r.public_id
    }));
  } catch (error) {
    await Promise.allSettled(resultados.map(r =>
      cloudinary.uploader.destroy(r.public_id)
    ));

    console.error('Error de almacenamiento:', error.http_code || 'UPLOAD_ERROR');
    throw fallo('No fue posible almacenar las fotografias', 502);
  }
}

function borrarImagen(url) {
  if (!url?.startsWith('/uploads/propiedades/')) return;

  const archivo = path.join(
    env.uploadsDir,
    'propiedades',
    path.basename(url)
  );

  fs.rm(archivo, { force: true }, () => {});
}

async function borrarCargaFallida(publicId) {
  const entorno = process.env.CLOUDINARY_ENTORNO;

  if (!['pruebas', 'produccion'].includes(entorno)) return;

  const prefijo = `epresedi/${entorno}/propiedades/`;

  if (!publicId?.startsWith(prefijo)) return;

  if (!/^[a-f0-9]{32}$/.test(publicId.slice(prefijo.length))) return;

  configurarCloudinary();

  return cloudinary.uploader.destroy(publicId, {
    resource_type: 'image',
    invalidate: true
  });
}

module.exports = {
  recibir,
  guardarImagenes,
  borrarImagen,
  borrarCargaFallida
};