import React, { useState } from 'react';
import { Building2, Download, FileText, Image } from 'lucide-react';
import { api, descargar, dinero, cap } from '../api.js';
import { Badge, Cargando, usePeticion, useToast } from '../ui.jsx';

export default function DetalleOferta({ solicitud, esAdmin, onCambio }) {
  const toast = useToast();
  const base = `/atencion/ofertas/${solicitud.id}`;
  const r = usePeticion(() => api(base), [solicitud.id]);
  const [ocupado, setOcupado] = useState(null);

  const [decision, setDecision] = useState('');
  const [motivo, setMotivo] = useState('');
  const [direccion, setDireccion] = useState(solicitud.direccion || '');
  const [propietario, setPropietario] = useState('');
  const propietarios = usePeticion(() => esAdmin && r.datos?.decision === 'aprobada' && !r.datos?.fk_propiedad ? api('/propietarios') : Promise.resolve([]), [esAdmin, r.datos?.decision, r.datos?.fk_propiedad]);
  async function guardar(e, formalizar = false) {
    e.preventDefault();
    if (ocupado !== null) return;
    setOcupado('gestion');
    try {
      await api(base + (formalizar ? '/formalizar' : '/decision'), {metodo: formalizar ? 'POST' : 'PATCH', cuerpo: formalizar ? {direccion,id_propietario: propietario ? Number(propietario) : null} : {decision,motivo}});
      toast(formalizar ? 'Inmueble inactivo creado' : 'Decisión registrada');
      onCambio();
    } catch(e) { toast(e.message,'error'); } finally { setOcupado(null); }
  }

  async function bajar(archivo) {
    if (ocupado !== null) return;

    setOcupado(archivo.id_archivo);

    try {
      await descargar(
        `${base}/archivos/${archivo.id_archivo}/descargar`,
        `archivo-${archivo.id_archivo}.${archivo.formato}`
      );

      toast('Descarga completada');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setOcupado(null);
    }
  }

  if (r.cargando) return <Cargando/>;

  if (r.error || !r.datos) {
    return (
      <section className="tarjeta tarjeta-pad">
        <p role="alert">
          No se pudo consultar el ofrecimiento.
        </p>
        <button type="button" className="btn sec"
          onClick={r.recargar}>
          Reintentar
        </button>
      </section>
    );
  }

  const o = r.datos;
  const archivos = Array.isArray(o.archivos) ? o.archivos : [];

  const tonos = {
    pendiente: 'warn',
    aprobada: 'ok',
    rechazada: 'muted'
  };

  return (
    <section className="tarjeta tarjeta-pad form-col">
      <h3><Building2 size={18}/> Detalles del ofrecimiento</h3>

      <div>
        <Badge tono={tonos[o.decision]}>
          {cap(o.decision)}
        </Badge>
      </div>

      <div className="rejilla-form">
        <p><b>Modalidad:</b> {cap(o.modalidad)}</p>
        <p><b>Tipo:</b> {o.tipo_nombre}</p>
        <p><b>Área:</b> {o.area_m2 == null
          ? 'No indicada' : `${o.area_m2} m²`}</p>
        <p><b>Habitaciones:</b> {o.habitaciones ?? 'No indicado'}</p>
        <p><b>Baños:</b> {o.banos ?? 'No indicado'}</p>
        <p><b>Parqueaderos:</b> {o.parqueaderos ?? 'No indicado'}</p>
        <p><b>Precio esperado:</b> {o.precio_esperado == null
          ? 'No indicado' : dinero(o.precio_esperado)}</p>
      </div>

      {o.motivo_decision && (
        <p><b>Motivo de la decisión:</b> {o.motivo_decision}</p>
      )}

      {esAdmin && o.decision === 'pendiente' && ['en atención','pendiente de visita'].includes(solicitud.estado) && (
        <form className="form-col" onSubmit={e=>guardar(e)}>
          <h4>Decisión después de la visita</h4>
          <select required value={decision} onChange={e=>setDecision(e.target.value)}><option value="">Seleccionar decisión</option><option value="aprobada">Aprobar</option><option value="rechazada">Rechazar</option></select>
          <textarea required maxLength={1900} placeholder="Motivo de la decisión" value={motivo} onChange={e=>setMotivo(e.target.value)}/>
          <button className="btn" disabled={ocupado !== null || !decision || !motivo.trim()}>Registrar decisión</button>
        </form>
      )}
      {esAdmin && o.decision === 'aprobada' && !o.fk_propiedad && (
        <form className="form-col" onSubmit={e=>guardar(e,true)}>
          <h4>Formalizar propietario e inmueble</h4>
          <p>El inmueble se creará inactivo, sin publicar los archivos privados.</p>
          <select value={propietario} onChange={e=>setPropietario(e.target.value)} disabled={propietarios.cargando || !!propietarios.error}>
            <option value="">Crear propietario nuevo</option>
            {(Array.isArray(propietarios.datos) ? propietarios.datos : []).map(p=><option key={p.id_propietario} value={p.id_propietario}>{p.nombre} · {p.correo}</option>)}
          </select>
          <input required maxLength={150} value={direccion} onChange={e=>setDireccion(e.target.value)} placeholder="Dirección del inmueble"/>
          <button className="btn" disabled={ocupado !== null || propietarios.cargando || !!propietarios.error || !direccion.trim()}>Crear inmueble inactivo</button>
        </form>
      )}
      {o.fk_propiedad && <p>Inmueble vinculado: #{o.fk_propiedad} · Propietario #{o.fk_propietario}</p>}
      <h4>Fotografías y documentos privados</h4>

      <small>
        Archivos disponibles únicamente para el personal autorizado.
      </small>

      {!archivos.length && (
        <p>El solicitante no adjuntó archivos.</p>
      )}

      {archivos.map(a => (
        <article className="tarjeta tarjeta-pad"
          key={a.id_archivo}>

          <p style={{ overflowWrap: 'anywhere' }}>
            {a.categoria === 'fotografia'
              ? <Image size={17}/>
              : <FileText size={17}/>}
            {' '}{a.nombre_original}
          </p>

          <small>
            {a.formato.toUpperCase()} ·
            {' '}{(Number(a.bytes) / 1024).toFixed(2)} KB
          </small>

          <div style={{ marginTop: 8 }}>
            <button type="button" className="btn sec sm"
              disabled={ocupado !== null}
              onClick={() => bajar(a)}>
              <Download size={15}/>
              {ocupado === a.id_archivo
                ? 'Descargando...' : 'Descargar'}
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}