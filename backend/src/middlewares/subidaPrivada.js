const multer = require('multer');
const { fallo } = require('../utils/errores');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL = 25 * 1024 * 1024;

const recibirPrivados = multer({
  storage: {
    _handleFile(req, file, cb) {
      const partes = [];
      let bytes = 0, excedido = false;
      file.stream.on('data', parte => {
        req.bytesPrivados = (req.bytesPrivados || 0) + parte.length;
        if (req.bytesPrivados > MAX_TOTAL) { excedido = true; partes.length = 0; }
        if (!excedido) { partes.push(parte); bytes += parte.length; }
      });
      let terminado = false;
      const finalizar = (...args) => { if (!terminado) { terminado = true; cb(...args); } };
      file.stream.once('error', finalizar);
      file.stream.once('end', () => excedido ? finalizar(fallo('Los archivos no pueden superar 25 MB en total')) : finalizar(null, {buffer: Buffer.concat(partes, bytes), size: bytes}));
    },
    _removeFile(req, file, cb) { delete file.buffer; cb(null); }
  },
  limits: {
    fileSize: MAX_BYTES,
    files: 15,
    fields: 20,
    fieldSize: 16384,
    parts: 35
  }
}).fields([
  { name: 'fotografias', maxCount: 10 },
  { name: 'documentos', maxCount: 5 }
]);

function detectarFormato(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;

  if (buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff) {
    return 'jpg';
  }

  if (buffer.length >= 8 &&
      buffer.subarray(0, 8).equals(
        Buffer.from([
          0x89, 0x50, 0x4e, 0x47,
          0x0d, 0x0a, 0x1a, 0x0a
        ])
      )) {
    return 'png';
  }

  if (buffer.length >= 12 &&
      buffer.subarray(0, 4).toString() === 'RIFF' &&
      buffer.subarray(8, 12).toString() === 'WEBP') {
    return 'webp';
  }

  if (buffer.subarray(0, 5).toString() === '%PDF-') {
    return 'pdf';
  }

  return null;
}

function validarArchivos(archivos = {}) {
  const resultado = [];
  let total = 0;

  const grupos = [
    ['fotografias', 'fotografia', ['jpg', 'png', 'webp'], 10],
    ['documentos', 'documento', ['pdf', 'jpg', 'png'], 5]
  ];

  for (const [campo, categoria, formatos, maximo] of grupos) {
    const lista = archivos[campo] || [];

    if (lista.length > maximo) {
      throw fallo('Demasiados archivos en ' + campo);
    }

    for (const archivo of lista) {
      const formato = detectarFormato(archivo.buffer);

      if (!formatos.includes(formato)) {
        throw fallo('Formato no permitido en ' + campo);
      }

      const bytes = archivo.buffer.length;

      if (!bytes || bytes > MAX_BYTES) {
        throw fallo('Cada archivo debe pesar maximo 5 MB');
      }

      total += bytes;

      if (total > MAX_TOTAL) {
        throw fallo('Los archivos no pueden superar 25 MB en total');
      }

      resultado.push({
        buffer: archivo.buffer,
        categoria,
        formato,
        bytes,
        nombre_original: String(archivo.originalname || 'archivo')
          .replace(/[\x00-\x1f\x7f]/g, '')
          .replace(/[\\/]/g, '_')
          .slice(0, 255)
      });
    }
  }

  return resultado;
}

module.exports = {
  recibirPrivados,
  detectarFormato,
  validarArchivos
};