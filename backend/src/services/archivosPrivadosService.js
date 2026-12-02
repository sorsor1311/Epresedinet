const cloudinary = require('cloudinary').v2;
const { randomBytes } = require('node:crypto');
const { fallo } = require('../utils/errores');

const FORMATOS = ['jpg', 'png', 'webp', 'pdf'];

function configurar() {
  const cloud_name = process.env.CLOUDINARY_CLOUD_NAME;
  const api_key = process.env.CLOUDINARY_API_KEY;
  const api_secret = process.env.CLOUDINARY_API_SECRET;
  const entorno = process.env.CLOUDINARY_ENTORNO;

  if (!cloud_name || !api_key || !api_secret ||
      !['pruebas', 'produccion'].includes(entorno)) {
    throw fallo('Almacenamiento privado no configurado', 503);
  }

  cloudinary.config({
    cloud_name,
    api_key,
    api_secret,
    secure: true
  });

  return entorno;
}

function validarReferencia(archivo) {
  const entorno = configurar();
  const prefijo = `epresedi/${entorno}/`;

  if (!archivo ||
      archivo.resource_type !== 'raw' ||
      !FORMATOS.includes(archivo.formato) ||
      typeof archivo.public_id !== 'string' ||
      !archivo.public_id.startsWith(prefijo) ||
      !/^(ofertas|servicios)\/(fotografias|documentos)\/[a-f0-9]{32}\.(jpg|png|webp|pdf)$/
        .test(archivo.public_id.slice(prefijo.length)) ||
      !archivo.public_id.endsWith('.' + archivo.formato)) {
    throw fallo('Referencia de archivo no valida');
  }
}

async function eliminarPrivado(archivo) {
  validarReferencia(archivo);

  const resultado = await cloudinary.uploader.destroy(
    archivo.public_id,
    {
      resource_type: 'raw',
      type: 'authenticated',
      invalidate: true
    }
  );

  if (!['ok', 'not found'].includes(resultado.result)) {
    throw new Error('No se pudo eliminar el archivo privado');
  }

  return resultado;
}

async function guardarPrivados(archivos = [], modulo = 'ofertas') {
  if (!['ofertas','servicios'].includes(modulo)) throw fallo('Módulo inválido');
  if (!archivos.length) return [];

  const entorno = configurar();
  const guardados = [];

  try {
    for (const archivo of archivos) {
      if (!FORMATOS.includes(archivo.formato) ||
          !['fotografia', 'documento'].includes(archivo.categoria)) {
        throw fallo('Archivo no valido');
      }

      const carpeta = archivo.categoria === 'fotografia'
        ? 'fotografias'
        : 'documentos';

      const publicId =
        `epresedi/${entorno}/${modulo}/${carpeta}/` +
        randomBytes(16).toString('hex') +
        '.' + archivo.formato;

      const registro = {
        public_id: publicId,
        resource_type: 'raw',
        categoria: archivo.categoria,
        formato: archivo.formato,
        nombre_original: archivo.nombre_original,
        bytes: archivo.bytes
      };

      guardados.push(registro);

      const resultado = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream({
          public_id: publicId,
          resource_type: 'raw',
          type: 'authenticated',
          overwrite: false,
          timeout: 60000
        }, (error, data) => {
          if (error) reject(error);
          else resolve(data);
        });

        stream.on('error', reject);
        stream.end(archivo.buffer);
      });

      if (resultado.resource_type !== 'raw' ||
          resultado.type !== 'authenticated' ||
          resultado.public_id !== publicId ||
          resultado.bytes !== archivo.bytes) {
        throw new Error('Respuesta de almacenamiento inesperada');
      }
    }

    return guardados;

  } catch (error) {
    const limpieza = await Promise.allSettled(
      guardados.map(eliminarPrivado)
    );

    if (limpieza.some(r => r.status === 'rejected')) {
      console.error('Limpieza de archivos privados incompleta');
    }

    console.error(
      'Error de almacenamiento privado:',
      error.http_code || error.code || 'UPLOAD_ERROR'
    );

    throw fallo('No fue posible almacenar los archivos', 502);
  }
}

function generarDescargaPrivada(archivo) {
  validarReferencia(archivo);

  return cloudinary.utils.private_download_url(
    archivo.public_id,
    undefined,
    {
      resource_type: 'raw',
      type: 'authenticated',
      expires_at: Math.floor(Date.now() / 1000) + 60,
      attachment: true
    }
  );
}

module.exports = {
  guardarPrivados,
  eliminarPrivado,
  generarDescargaPrivada
};