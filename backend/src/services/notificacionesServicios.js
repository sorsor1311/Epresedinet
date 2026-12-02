const pool = require('../config/db');
const { notificar, textoFecha } = require('./notificationService');

async function enviar(destino, asunto, contenido, agente = null) {
  if (!destino) return false;

  try {
    return await notificar(destino, asunto, contenido, agente);
  } catch (e) {
    console.error('No se pudo registrar la notificacion:', e.code || e.name);
    return false;
  }
}

async function notificarServicio(evento, datos) {
  try {
    const { id, codigo, nombre, correo, servicio, agente } = datos;

    const firma = '\n\nEPRESEDI S.A.S.';
    const referencia = `Servicio: ${servicio}\nCodigo: ${codigo}`;

    if (evento === 'recibida') {
      return await enviar(
        correo,
        'Solicitud recibida - EPRESEDI',
        `Hola ${nombre},\n\nRecibimos tu solicitud correctamente.\n\n${referencia}\n\nConserva tu codigo para consultar el estado de la solicitud.${firma}`
      );
    }

    if (['oferta_aprobada','oferta_rechazada'].includes(evento)) {
      const estado = evento === 'oferta_aprobada' ? 'aprobado' : 'rechazado';
      return await enviar(correo, 'Resultado del ofrecimiento - EPRESEDI', `Hola ${nombre},\n\nTu ofrecimiento ha sido ${estado}.\n${referencia}\nComunícate con EPRESEDI para conocer los siguientes pasos.${firma}`);
    }

    if (evento === 'finalizada') {
      return await enviar(
        correo,
        'Servicio finalizado - EPRESEDI',
        `Hola ${nombre},\n\nTu solicitud ha sido marcada como finalizada.\n\n${referencia}\n\nGracias por confiar en nosotros.${firma}`
      );
    }

    if (evento === 'asignada') {
      const [[asesor]] = await pool.execute(
        `SELECT a.nombre, u.correo
         FROM agentes a
         JOIN usuarios u ON u.id_usuario = a.fk_usuario
         WHERE a.id_agente = ? AND a.activo = 1`,
        [agente]
      );

      if (!asesor) return false;

      return await enviar(
        asesor.correo,
        'Nueva solicitud asignada - EPRESEDI',
        `Hola ${asesor.nombre},\n\nTienes una solicitud asignada.\n\n${referencia}\n\nConsulta los detalles desde tu panel de solicitudes.${firma}`,
        agente
      );
    }

    return false;

  } catch (e) {
    console.error('Error de notificacion de servicio:', e.code || e.name);
    return false;
  }
}

async function notificarVisita(evento, datos) {
  try {
    const [[asesor]] = await pool.execute(
      `SELECT a.nombre, u.correo
       FROM agentes a
       JOIN usuarios u ON u.id_usuario = a.fk_usuario
       WHERE a.id_agente = ?`,
      [datos.fk_agente]
    );

    const acciones = {
      programada: 'programada',
      reprogramada: 'reprogramada',
      cancelada: 'cancelada'
    };

    if (!acciones[evento]) return false;

    const asunto = `Visita tecnica ${acciones[evento]} - EPRESEDI`;

    const horario = datos.fecha_inicio
      ? `\nInicio: ${textoFecha(datos.fecha_inicio)}`
      : '';

    const fin = datos.fecha_fin
      ? `\nFin: ${textoFecha(datos.fecha_fin)}`
      : '';

    const referencia =
      `Servicio: ${datos.servicio}\n` +
      `Codigo: ${datos.codigo}` +
      horario + fin;

    const cliente =
      `Hola ${datos.nombre},\n\n` +
      `Tu visita tecnica ha sido ${acciones[evento]}.\n\n` +
      referencia +
      `\nAsesor: ${asesor?.nombre || 'EPRESEDI'}` +
      '\n\nEPRESEDI S.A.S.';

    const interno =
      `Hola ${asesor?.nombre || ''},\n\n` +
      `Una visita tecnica ha sido ${acciones[evento]}.\n\n` +
      referencia +
      '\n\nConsulta los detalles desde tu panel.' +
      '\n\nEPRESEDI S.A.S.';

    const resultados = await Promise.all([
      enviar(datos.correo, asunto, cliente, datos.fk_agente),
      enviar(asesor?.correo, asunto, interno, datos.fk_agente)
    ]);

    return {
      cliente: resultados[0],
      asesor: resultados[1]
    };

  } catch (e) {
    console.error('Error de notificacion de visita:', e.code || e.name);
    return false;
  }
}

module.exports = {
  notificarServicio,
  notificarVisita
};