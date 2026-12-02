const test = require('node:test');
const assert = require('node:assert/strict');

const {
  detectarFormato,
  validarArchivos
} = require('../src/middlewares/subidaPrivada');

const png = Buffer.from([
  0x89, 0x50, 0x4e, 0x47,
  0x0d, 0x0a, 0x1a, 0x0a
]);

const jpg = Buffer.from([0xff, 0xd8, 0xff]);
const webp = Buffer.from('RIFF0000WEBP');
const pdf = Buffer.from('%PDF-1.4\nDocumento de prueba');

const archivo = buffer => ({
  buffer,
  originalname: 'prueba'
});

for (const [formato, buffer] of [
  ['png', png],
  ['jpg', jpg],
  ['webp', webp],
  ['pdf', pdf]
]) {
  test('detecta la firma ' + formato, () => {
    assert.equal(detectarFormato(buffer), formato);
  });
}

test('rechaza formatos desconocidos', () => {
  assert.equal(detectarFormato(Buffer.from('texto')), null);
});

test('rechaza archivos vacios', () => {
  assert.throws(() => validarArchivos({
    fotografias: [archivo(Buffer.alloc(0))]
  }));
});

test('rechaza PDF como fotografia', () => {
  assert.throws(() => validarArchivos({
    fotografias: [archivo(pdf)]
  }));
});

test('rechaza WebP como documento', () => {
  assert.throws(() => validarArchivos({
    documentos: [archivo(webp)]
  }));
});

test('rechaza mas de diez fotografias', () => {
  assert.throws(() => validarArchivos({
    fotografias: Array.from(
      { length: 11 }, () => archivo(png)
    )
  }));
});

test('rechaza mas de cinco documentos', () => {
  assert.throws(() => validarArchivos({
    documentos: Array.from(
      { length: 6 }, () => archivo(pdf)
    )
  }));
});

test('rechaza archivos superiores a cinco MB', () => {
  const grande = Buffer.alloc(5 * 1024 * 1024 + 1);
  png.copy(grande);

  assert.throws(() => validarArchivos({
    fotografias: [archivo(grande)]
  }));
});

test('rechaza mas de veinticinco MB en total', () => {
  const grande = Buffer.alloc(5 * 1024 * 1024);
  png.copy(grande);

  assert.throws(() => validarArchivos({
    fotografias: Array.from(
      { length: 6 }, () => archivo(grande)
    )
  }));
});