import React, { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, XCircle } from 'lucide-react';
import { api, cap, hoy, ymd, sumar, etiquetaHora } from '../api.js';
import { Campo, Badge, Cargando, usePeticion, useToast } from '../ui.jsx';

const DURACIONES = [30, 60, 90, 120];

const ACTIVA = v =>
  ['programada', 'reprogramada'].includes(v.estado);

const TONOS = {
  programada: 'info',
  reprogramada: 'warn',
  realizada: 'ok',
  cancelada: 'muted'
};

const mostrarFecha = valor =>
  valor ? String(valor).slice(0, 16).replace('T', ' ') : '';

export default function VisitasServicio({
  solicitud: s,
  onCambio
}) {
  const toast = useToast();

  const base = `/atencion/servicios/${s.id}/visitas`;

  const r = usePeticion(() => api(base), [s.id]);

  const [accion, setAccion] = useState('');
  const [seleccionada, setSeleccionada] = useState(null);
  const [fecha, setFecha] = useState('');
  const [hora, setHora] = useState('');
  const [duracion, setDuracion] = useState(60);
  const [horas, setHoras] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [nota, setNota] = useState('');
  const [error, setError] = useState('');

  const visitas = Array.isArray(r.datos) ? r.datos : [];

  const activa = visitas.find(ACTIVA);

  const agendando = ['programar', 'reprogramar'].includes(accion);

  const puedeProgramar =
    s.fk_agente &&
    ['en atención', 'pendiente de visita'].includes(s.estado) &&
    !activa &&
    !r.cargando &&
    !r.error;

  useEffect(() => {
    if (!agendando || !fecha) {
      setHoras([]);
      setBuscando(false);
      return;
    }

    let vigente = true;

    setHoras([]);
    setHora('');
    setError('');
    setBuscando(true);

    const q = new URLSearchParams({
      fecha,
      duracion: String(duracion)
    });

    if (accion === 'reprogramar' && seleccionada) {
      q.set('id_visita', String(seleccionada.id_visita));
    }

    api(`${base}/disponibilidad?${q.toString()}`)
      .then(d => {
        if (vigente) setHoras(d.horas || []);
      })
      .catch(e => {
        if (vigente) setError(e.message);
      })
      .finally(() => {
        if (vigente) setBuscando(false);
      });

    return () => { vigente = false; };

  }, [base, accion, agendando, fecha, duracion, seleccionada]);

  function abrir(tipo, visita = null) {
    setAccion(tipo);
    setSeleccionada(visita);
    setFecha('');
    setHora('');
    setDuracion(Number(visita?.duracion || 60));
    setNota('');
    setError('');
    setHoras([]);
  }

  function cerrar() {
    setAccion('');
    setSeleccionada(null);
    setError('');
    setNota('');
  }

  async function guardar(e) {
    e.preventDefault();

    if (ocupado) return;

    setOcupado(true);
    setError('');

    try {
      let ruta = base;
      let metodo = 'POST';
      let cuerpo = {};

      if (accion === 'programar') {
        cuerpo = {
          fecha,
          hora,
          duracion,
          observaciones: nota
        };

      } else {
        ruta += `/${seleccionada.id_visita}/${accion}`;
        metodo = 'PATCH';

        if (accion === 'reprogramar') {
          cuerpo = {
            fecha,
            hora,
            duracion,
            motivo: nota
          };
        }

        if (accion === 'cancelar') {
          cuerpo = { motivo: nota };
        }

        if (accion === 'finalizar') {
          cuerpo = { observaciones: nota };
        }
      }

      await api(ruta, { metodo, cuerpo });

      toast('Visita actualizada correctamente');

      cerrar();
      onCambio();

    } catch (e) {
      setError(e.message);
    } finally {
      setOcupado(false);
    }
  }

  const TITULOS = {
    programar: 'Programar visita técnica',
    reprogramar: 'Reprogramar visita técnica',
    cancelar: 'Cancelar visita técnica',
    finalizar: 'Registrar visita realizada'
  };

  return (
    <section className="tarjeta tarjeta-pad form-col">
      <h3><CalendarClock size={18}/> Visitas técnicas</h3>

      <p>
        <b>Asesor responsable:</b> {s.asesor || 'Sin asignar'}
      </p>

      {!s.fk_agente && (
        <small>Asigna un asesor antes de programar una visita.</small>
      )}

      {r.cargando && <Cargando/>}

      {r.error && (
        <div>
          <p role="alert">No se pudieron consultar las visitas.</p>
          <button type="button" className="btn sec"
            onClick={r.recargar}>Reintentar</button>
        </div>
      )}

      {!r.cargando && !r.error && !visitas.length && (
        <p>No hay visitas registradas.</p>
      )}

      {visitas.map(v => (
        <article key={v.id_visita}
          className="tarjeta tarjeta-pad">

          <Badge tono={TONOS[v.estado]}>
            {cap(v.estado)}
          </Badge>

          <p style={{ marginTop: 10 }}>
            <b>Inicio:</b> {mostrarFecha(v.fecha_inicio)}
          </p>

          <p><b>Fin:</b> {mostrarFecha(v.fecha_fin)}</p>
          <p><b>Duración:</b> {v.duracion} minutos</p>
          <p><b>Asesor:</b> {v.asesor}</p>

          {v.observaciones && <p>{v.observaciones}</p>}

          {v.motivo_cancelacion && (
            <p><b>Motivo:</b> {v.motivo_cancelacion}</p>
          )}

          {ACTIVA(v) && s.estado === 'visita confirmada' && !accion && (
            <div style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 8,
              marginTop: 12
            }}>
              <button type="button" className="btn sec sm"
                onClick={() => abrir('reprogramar', v)}>
                <CalendarClock size={15}/> Reprogramar
              </button>

              <button type="button" className="btn sm"
                onClick={() => abrir('finalizar', v)}>
                <CheckCircle2 size={15}/> Marcar realizada
              </button>

              <button type="button" className="btn peligro sm"
                onClick={() => abrir('cancelar', v)}>
                <XCircle size={15}/> Cancelar
              </button>
            </div>
          )}
        </article>
      ))}

      {puedeProgramar && !accion && (
        <button type="button" className="btn"
          onClick={() => abrir('programar')}>
          <CalendarClock size={16}/> Programar visita
        </button>
      )}

      {accion && (
        <form className="form-col" onSubmit={guardar}>
          <h4>{TITULOS[accion]}</h4>

          {agendando && <>
            <Campo etiqueta="Duración de la visita">
              <select value={duracion} disabled={ocupado}
                onChange={e => {
                  setHora('');
                  setDuracion(Number(e.target.value));
                }}>
                {DURACIONES.map(d => (
                  <option key={d} value={d}>{d} minutos</option>
                ))}
              </select>
            </Campo>

            <Campo etiqueta="Fecha de la visita">
              <input type="date" required
                min={hoy()}
                max={ymd(sumar(new Date(), 90))}
                value={fecha}
                disabled={ocupado}
                onChange={e => {
                  setHora('');
                  setFecha(e.target.value);
                }}/>
            </Campo>

            {buscando && <Cargando texto="Buscando horarios..."/>}

            {fecha && !buscando && !error && !horas.length && (
              <p>No hay horarios disponibles para este asesor.</p>
            )}

            {!!horas.length && !buscando && (
              <div className="horas">
                {horas.map(h => (
                  <button type="button" key={h}
                    disabled={ocupado}
                    className={'hora' + (hora === h ? ' activo' : '')}
                    onClick={() => setHora(h)}>
                    {etiquetaHora(h)}
                  </button>
                ))}
              </div>
            )}
          </>}

          <Campo etiqueta={
            accion === 'programar'
              ? 'Observaciones (opcional)'
              : accion === 'finalizar'
                ? 'Resultado de la visita'
                : 'Motivo del cambio'
          }>
            <textarea
              rows={4}
              value={nota}
              disabled={ocupado}
              required={accion !== 'programar'}
              maxLength={
                accion === 'programar' ? 2000 :
                accion === 'finalizar' ? 1500 : 500
              }
              onChange={e => setNota(e.target.value)}
            />
          </Campo>

          {error && <p role="alert" style={{
            color: 'var(--danger)'
          }}>{error}</p>}

          <div className="acciones-form">
            <button type="button" className="btn ghost"
              disabled={ocupado} onClick={cerrar}>
              Volver
            </button>

            <button className={
              accion === 'cancelar' ? 'btn peligro' : 'btn'
            } disabled={
              ocupado ||
              (agendando && (!fecha || !hora || buscando)) ||
              (accion !== 'programar' && !nota.trim())
            }>
              {ocupado ? 'Guardando...' : 'Confirmar'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}