const test = require('node:test');
const assert = require('node:assert/strict');
const { elegirAsesor } = require('../src/services/agendaService');

const contexto = {
  fecha: '2026-12-10',
  horarios: [
    {
      fk_agente: 1,
      hora_inicio: '08:00',
      hora_fin: '17:00'
    }
  ],
  ocupados: [
    {
      fk_agente: 1,
      inicio: '2026-12-10 09:00:00',
      id_solicitud: null,
      id_visita_servicio: 15,
      duracion: 90
    }
  ]
};

test('una cita no puede cruzarse con una visita tecnica', () => {
  assert.equal(elegirAsesor(contexto, '08:30'), null);
  assert.equal(elegirAsesor(contexto, '09:00'), null);
  assert.equal(elegirAsesor(contexto, '10:00'), null);
});

test('permite una cita al finalizar la visita', () => {
  assert.equal(elegirAsesor(contexto, '10:30'), 1);
});

test('permite una cita que termina antes de la visita', () => {
  assert.equal(elegirAsesor(contexto, '08:00'), 1);
});

test('una visita de 120 minutos debe caber en el horario laboral', () => {
  assert.equal(
    elegirAsesor(contexto, '16:00', { duracion: 120 }),
    null
  );
});

test('permite una visita de 30 minutos en un espacio libre', () => {
  assert.equal(
    elegirAsesor(contexto, '08:30', { duracion: 30 }),
    1
  );
});

test('al reprogramar se ignora la propia visita', () => {
  assert.equal(
    elegirAsesor(contexto, '09:30', {
      duracion: 90,
      excluirVisita: 15
    }),
    1
  );
});

test('respeta el asesor responsable de la solicitud', () => {
  assert.equal(
    elegirAsesor(contexto, '11:00', {
      soloAgente: 2,
      duracion: 60
    }),
    null
  );
});

test('una visita tecnica tampoco puede cruzarse con una cita', () => {
  const agenda = {
    ...contexto,
    ocupados: [
      {
        fk_agente: 1,
        inicio: '2026-12-10 11:00:00',
        id_solicitud: 25,
        duracion: 60
      }
    ]
  };

  assert.equal(
    elegirAsesor(agenda, '10:00', { duracion: 120 }),
    null
  );
});

test('al reprogramar se ignora la propia visita antigua', () => {
  const agenda = {
    ...contexto,
    ocupados: [
      {
        fk_agente: 1,
        inicio: '2026-12-10 09:00:00',
        id_visita_antigua: 20,
        duracion: 60
      }
    ]
  };

  assert.equal(
    elegirAsesor(agenda, '09:30', {
      excluirVisitaAntigua: 20
    }),
    1
  );
});

test('no se ignoran otras visitas antiguas al reprogramar', () => {
  const agenda = {
    ...contexto,
    ocupados: [
      {
        fk_agente: 1,
        inicio: '2026-12-10 09:00:00',
        id_visita_antigua: 21,
        duracion: 60
      }
    ]
  };

  assert.equal(
    elegirAsesor(agenda, '09:30', {
      excluirVisitaAntigua: 20
    }),
    null
  );
});

test('el balanceo considera las visitas tecnicas', () => {
  const agenda = {
    ...contexto,
    horarios: [
      ...contexto.horarios,
      {
        fk_agente: 2,
        hora_inicio: '08:00',
        hora_fin: '17:00'
      }
    ]
  };

  assert.equal(elegirAsesor(agenda, '11:00'), 2);
});

test('el balanceo considera las visitas antiguas', () => {
  const agenda = {
    ...contexto,
    horarios: [
      ...contexto.horarios,
      {
        fk_agente: 2,
        hora_inicio: '08:00',
        hora_fin: '17:00'
      }
    ],
    ocupados: [
      {
        fk_agente: 1,
        inicio: '2026-12-10 09:00:00',
        id_visita_antigua: 30,
        duracion: 60
      }
    ]
  };

  assert.equal(elegirAsesor(agenda, '11:00'), 2);
});


const validarFechaAgenda = require('../src/services/agendaService').interpretarFechaHora;
const pruebaFecha = require('node:test');
const verificarFecha = require('node:assert/strict');

pruebaFecha('rechaza fechas inexistentes', () => {
  verificarFecha.throws(() =>
    validarFechaAgenda('2027-02-30', '10:00')
  );
});

pruebaFecha('rechaza una fecha bisiesta incorrecta', () => {
  verificarFecha.throws(() =>
    validarFechaAgenda('2027-02-29', '10:00')
  );
});

pruebaFecha('acepta una fecha bisiesta valida', () => {
  verificarFecha.deepEqual(
    validarFechaAgenda('2028-02-29', '10:30'),
    { fecha: '2028-02-29', hora: '10:30' }
  );
});

pruebaFecha('rechaza las 24 horas', () => {
  verificarFecha.throws(() =>
    validarFechaAgenda('2027-01-10', '24:00')
  );
});

pruebaFecha('rechaza minutos invalidos', () => {
  verificarFecha.throws(() =>
    validarFechaAgenda('2027-01-10', '10:75')
  );
});

pruebaFecha('acepta una fecha y hora combinadas', () => {
  verificarFecha.deepEqual(
    validarFechaAgenda('2027-01-10T10:30'),
    { fecha: '2027-01-10', hora: '10:30' }
  );
});