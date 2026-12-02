import React, { useState } from 'react';
import { Search, ClipboardList, History, UserRound } from 'lucide-react';
import { api, cap } from '../api.js';
import {
  Modal, Campo, Badge, Cargando, Vacio,
  usePeticion, useToast
} from '../ui.jsx';
import { Cab } from './Shell.jsx';
import { SERVICIOS } from '../publico/Servicios.jsx';
import VisitasServicio from './VisitasServicio.jsx';
import AdjuntosServicio from './AdjuntosServicio.jsx';
import DetalleOferta from './DetalleOferta.jsx';

const TRANSICIONES = {
  'pendiente': ['en revisión', 'rechazada', 'cancelada'],
  'en revisión': ['en atención', 'rechazada', 'cancelada'],
  'en atención': [
    'pendiente de visita', 'en cotización',
    'en ejecución', 'finalizada', 'rechazada', 'cancelada'
  ],
  'pendiente de visita': ['en atención', 'cancelada'],
  'visita confirmada': [],
  'en cotización': [
    'en atención', 'en ejecución', 'rechazada', 'cancelada'
  ],
  'en ejecución': ['finalizada', 'cancelada'],
  'finalizada': [],
  'rechazada': [],
  'cancelada': [],
  'cerrada': []
};

const TERMINALES = [
  'finalizada', 'rechazada', 'cancelada', 'cerrada'
];

const ESTADOS = Object.keys(TRANSICIONES);

const TONOS = {
  'pendiente': 'warn',
  'en revisión': 'info',
  'en atención': 'info',
  'pendiente de visita': 'warn',
  'visita confirmada': 'info',
  'en cotización': 'warn',
  'en ejecución': 'info',
  'finalizada': 'ok',
  'rechazada': 'muted',
  'cancelada': 'muted',
  'cerrada': 'muted'
};

function fecha(valor) {
  return valor
    ? new Date(valor).toLocaleString('es-CO')
    : 'Sin registro';
}

function Historial({ solicitud, onCerrar }) {
  const r = usePeticion(
    () => api(`/atencion/servicios/${solicitud.id}/historial`),
    [solicitud.id]
  );

  return (
    <Modal
      titulo="Historial de la solicitud"
      subtitulo={solicitud.codigo}
      ancho={650}
      onCerrar={onCerrar}
    >
      {r.cargando && <Cargando/>}
      {r.error && <p role="alert">No se pudo consultar el historial.</p>}

      {!r.cargando && !r.error && (r.datos || []).map(h => (
        <article
          className="tarjeta tarjeta-pad"
          key={h.id_historial}
          style={{ marginBottom: 12 }}
        >
          <Badge tono={TONOS[h.estado_nuevo]}>
            {cap(h.estado_nuevo)}
          </Badge>

          <p style={{ marginTop: 8 }}>
            <b>{h.responsable || 'Sistema o usuario no disponible'}</b>
          </p>

          <small>{fecha(h.creada_en)}</small>

          {h.estado_anterior &&
           h.estado_anterior !== h.estado_nuevo && (
            <p>
              {cap(h.estado_anterior)} → {cap(h.estado_nuevo)}
            </p>
          )}

          {h.observacion && (
            <p style={{
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              marginTop: 8
            }}>
              {h.observacion}
            </p>
          )}
        </article>
      ))}

      {!r.cargando && !r.error && !r.datos?.length && (
        <Vacio titulo="Sin movimientos registrados"/>
      )}
    </Modal>
  );
}

function Gestionar({ solicitud: s, esAdmin, onCerrar, onCambio }) {
  const toast = useToast();

  const [estado, setEstado] = useState(s.estado);
  const [observacion, setObservacion] = useState('');
  const [agente, setAgente] = useState(String(s.fk_agente || ''));
  const [notaAsignacion, setNotaAsignacion] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  const cerrado = TERMINALES.includes(s.estado);

  const asesores = usePeticion(
    () => esAdmin && !cerrado
      ? api('/atencion/agentes/detalle')
      : Promise.resolve([]),
    [esAdmin, cerrado]
  );

  const activos = (Array.isArray(asesores.datos)
    ? asesores.datos : []).filter(a => Number(a.activo) === 1);

  const opciones = [
    s.estado,
    ...(TRANSICIONES[s.estado] || []).filter(x =>
      s.servicio !== 'Ofrecimiento de inmueble' ||
      ['en revisión', 'en atención', 'pendiente de visita'].includes(x)
    )
  ].filter(x =>
    s.fk_agente ||
    ![
      'en atención', 'pendiente de visita',
      'en cotización', 'en ejecución', 'finalizada'
    ].includes(x) ||
    x === s.estado
  );

  async function guardar(e, asignacion = false) {
    e.preventDefault();

    if (ocupado) return;

    setOcupado(true);
    setError('');

    try {
      if (asignacion) {
        await api(`/atencion/servicios/${s.id}/asignar`, {
          metodo: 'PATCH',
          cuerpo: {
            fk_agente: Number(agente),
            observacion: notaAsignacion
          }
        });

        toast('Asesor asignado correctamente');
      } else {
        await api(`/atencion/servicios/${s.id}`, {
          metodo: 'PATCH',
          cuerpo: { estado, observacion }
        });

        toast('Solicitud actualizada correctamente');
      }

      onCambio();
    } catch (e) {
      setError(e.message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Modal
      titulo="Gestionar solicitud"
      subtitulo={s.codigo}
      ancho={700}
      onCerrar={onCerrar}
    >
      <div className="form-col">
        <h3>{s.servicio}</h3>

        <Badge tono={TONOS[s.estado]}>
          {cap(s.estado)}
        </Badge>

        <div className="tarjeta tarjeta-pad">
          <h4>Datos del solicitante</h4>
          <p><b>Nombre:</b> {s.nombre}</p>
          <p><b>Correo:</b> {s.correo}</p>
          <p><b>Teléfono:</b> {s.telefono}</p>
          <p><b>Fecha:</b> {fecha(s.creada_en)}</p>
          <p><b>Asesor:</b> {s.asesor || 'Sin asignar'}</p>
        </div>

        {(s.direccion || s.municipio || s.tipo_inmueble) && (
          <div className="tarjeta tarjeta-pad">
            <h4>Información del inmueble</h4>
            <p><b>Tipo:</b> {s.tipo_inmueble || 'No indicado'}</p>
            <p><b>Municipio:</b> {s.municipio || 'No indicado'}</p>
            <p><b>Barrio:</b> {s.barrio || 'No indicado'}</p>
            <p><b>Dirección:</b> {s.direccion || 'No indicada'}</p>
          </div>
        )}

        <div>
          <h4>Descripción de la solicitud</h4>
          <p style={{
            whiteSpace: 'pre-wrap',
            overflowWrap: 'anywhere'
          }}>
            {s.detalle}
          </p>
        </div>

        {error && <p role="alert">{error}</p>}

        {s.servicio === 'Ofrecimiento de inmueble' && (
          <DetalleOferta solicitud={s} esAdmin={esAdmin} onCambio={onCambio}/>
        )}

        {s.servicio !== 'Ofrecimiento de inmueble' && <AdjuntosServicio id={s.id}/>}
        <VisitasServicio
          solicitud={s}
          onCambio={onCambio}
        />
        {esAdmin && !cerrado && s.estado !== 'visita confirmada' && (
          <form
            className="form-col tarjeta tarjeta-pad"
            onSubmit={e => guardar(e, true)}
          >
            <h3>Asignar asesor responsable</h3>

            {asesores.cargando && <Cargando/>}

            {asesores.error && (
              <p role="alert">No se pudieron consultar los asesores.</p>
            )}

            <Campo etiqueta="Asesor">
              <select
                value={agente}
                onChange={e => setAgente(e.target.value)}
                required
                disabled={ocupado || asesores.cargando}
              >
                <option value="">Seleccionar asesor</option>
                {activos.map(a => (
                  <option key={a.id_agente} value={a.id_agente}>
                    {a.nombre}
                  </option>
                ))}
              </select>
            </Campo>

            <Campo etiqueta="Motivo u observación">
              <textarea
                value={notaAsignacion}
                onChange={e => setNotaAsignacion(e.target.value)}
                maxLength={1500}
                rows={2}
              />
            </Campo>

            <button
              className="btn sec"
              disabled={
                ocupado || !agente ||
                agente === String(s.fk_agente || '') ||
                !activos.some(a => String(a.id_agente) === agente)
              }
            >
              {s.fk_agente ? 'Reasignar asesor' : 'Asignar asesor'}
            </button>
          </form>
        )}

        {!cerrado && (
          <form
            className="form-col tarjeta tarjeta-pad"
            onSubmit={guardar}
          >
            <h3>Actualizar seguimiento</h3>

            <Campo etiqueta="Estado de la solicitud">
              <select
                value={estado}
                onChange={e => setEstado(e.target.value)}
                disabled={ocupado}
              >
                {opciones.map(x => (
                  <option key={x} value={x}>{cap(x)}</option>
                ))}
              </select>
            </Campo>

            <Campo etiqueta="Observaciones internas">
              <textarea
                value={observacion}
                onChange={e => setObservacion(e.target.value)}
                maxLength={2000}
                rows={4}
                required={
                  estado === s.estado ||
                  ['rechazada', 'cancelada'].includes(estado)
                }
                placeholder="Registra los avances de la atención..."
              />
            </Campo>

            <button
              className="btn"
              disabled={
                ocupado ||
                (estado === s.estado && !observacion.trim()) ||
                (['rechazada', 'cancelada'].includes(estado) &&
                 !observacion.trim())
              }
            >
              {ocupado ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </form>
        )}

        {cerrado && (
          <p>Esta solicitud está cerrada y no admite modificaciones.</p>
        )}
      </div>
    </Modal>
  );
}

export default function SolicitudesServicios({ usuario }) {
  const esAdmin = usuario.rol === 'Administrador';

  const [codigo, setCodigo] = useState('');
  const [buscar, setBuscar] = useState('');
  const [estado, setEstado] = useState('');
  const [servicio, setServicio] = useState('');
  const [pagina, setPagina] = useState(1);
  const [gestion, setGestion] = useState(null);
  const [historial, setHistorial] = useState(null);

  const r = usePeticion(() => {
    const q = new URLSearchParams({
      pagina: String(pagina),
      limite: '20',
      codigo: buscar,
      estado,
      servicio
    });

    return api('/atencion/servicios?' + q.toString(), {
      completa: true
    });
  }, [pagina, buscar, estado, servicio]);

  const filas = r.datos?.data || [];
  const pag = r.datos?.paginacion;
  const total = pag?.total || 0;

  function recargar() {
    setGestion(null);
    r.recargar();
  }

  return (
    <div>
      <Cab
        titulo="Solicitudes de servicios"
        sub={esAdmin
          ? 'Administra y supervisa las solicitudes recibidas'
          : 'Gestiona las solicitudes que tienes asignadas'}
      />

      <div className="tarjeta tarjeta-pad"
           style={{ marginBottom: 16 }}>
        <h3>{total} solicitudes encontradas</h3>
        <small>Resultados correspondientes a los filtros actuales</small>
      </div>

      <div className="tarjeta tarjeta-pad form-col"
           style={{ marginBottom: 16 }}>
        <form
          onSubmit={e => {
            e.preventDefault();
            setPagina(1);
            setBuscar(codigo.trim().toUpperCase());
          }}
        >
          <Campo etiqueta="Buscar por código">
            <input
              value={codigo}
              onChange={e => setCodigo(e.target.value)}
              placeholder="SER-..."
              maxLength={24}
            />
          </Campo>

          <button className="btn sec" style={{ marginTop: 8 }}>
            <Search size={16}/> Buscar
          </button>
        </form>

        <div className="rejilla-form">
          <Campo etiqueta="Estado">
            <select
              value={estado}
              onChange={e => {
                setPagina(1);
                setEstado(e.target.value);
              }}
            >
              <option value="">Todos los estados</option>
              {ESTADOS.map(x => (
                <option key={x} value={x}>{cap(x)}</option>
              ))}
            </select>
          </Campo>

          <Campo etiqueta="Servicio">
            <select
              value={servicio}
              onChange={e => {
                setPagina(1);
                setServicio(e.target.value);
              }}
            >
              <option value="">Todos los servicios</option>
              <option value="Ofrecimiento de inmueble">
                Ofrecimiento de inmueble
              </option>
              {SERVICIOS.map(([grupo, lista]) => (
                <optgroup key={grupo} label={grupo}>
                  {lista.map(x => (
                    <option key={x} value={x}>{x}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Campo>
        </div>

        <button
          className="btn ghost"
          onClick={() => {
            setCodigo('');
            setBuscar('');
            setEstado('');
            setServicio('');
            setPagina(1);
          }}
        >
          Limpiar filtros
        </button>
      </div>

      {r.cargando && <Cargando/>}

      {r.error && (
        <div className="tarjeta tarjeta-pad">
          <p role="alert">No se pudieron consultar las solicitudes.</p>
          <button className="btn sec" onClick={r.recargar}>
            Reintentar
          </button>
        </div>
      )}

      {!r.cargando && !r.error && filas.map(s => (
        <article
          className="tarjeta tarjeta-pad"
          key={s.id}
          style={{ marginBottom: 12 }}
        >
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: 12
          }}>
            <div>
              <h3>{s.servicio}</h3>
              <small>{s.codigo}</small>
            </div>

            <Badge tono={TONOS[s.estado]}>
              {cap(s.estado)}
            </Badge>
          </div>

          <p style={{ marginTop: 12 }}>
            <UserRound size={15}/> {s.nombre}
          </p>

          <p>{s.correo} · {s.telefono}</p>
          <p><b>Asesor:</b> {s.asesor || 'Sin asignar'}</p>
          <small>{fecha(s.creada_en)}</small>

          <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 8,
            marginTop: 16
          }}>
            <button
              className="btn sec sm"
              onClick={() => setHistorial(s)}
            >
              <History size={16}/> Historial
            </button>

            <button
              className="btn sm"
              onClick={() => setGestion(s)}
            >
              {TERMINALES.includes(s.estado)
                ? 'Ver detalles' : 'Gestionar'}
            </button>
          </div>
        </article>
      ))}

      {!r.cargando && !r.error && filas.length === 0 && (
        <Vacio
          icono={ClipboardList}
          titulo="No hay solicitudes"
          texto="No se encontraron solicitudes con los filtros seleccionados."
        />
      )}

      {!r.cargando && !r.error && pag && pag.paginas > 1 && (
        <div style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: 14,
          marginTop: 20
        }}>
          <button
            className="btn sec sm"
            disabled={pagina <= 1}
            onClick={() => setPagina(p => p - 1)}
          >
            Anterior
          </button>

          <span>Página {pagina} de {pag.paginas}</span>

          <button
            className="btn sec sm"
            disabled={pagina >= pag.paginas}
            onClick={() => setPagina(p => p + 1)}
          >
            Siguiente
          </button>
        </div>
      )}

      {gestion && (
        <Gestionar
          key={gestion.id}
          solicitud={gestion}
          esAdmin={esAdmin}
          onCerrar={() => setGestion(null)}
          onCambio={recargar}
        />
      )}

      {historial && (
        <Historial
          solicitud={historial}
          onCerrar={() => setHistorial(null)}
        />
      )}
    </div>
  );
}