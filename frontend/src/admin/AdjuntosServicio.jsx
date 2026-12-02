import React, {useState} from 'react';
import {api, descargar} from '../api.js';
import {usePeticion, useToast} from '../ui.jsx';
export default function AdjuntosServicio({id}) {
 const ruta = `/atencion/servicios/${id}/archivos`;
 const r = usePeticion(()=>api(ruta),[id]);
 const toast = useToast();
 const [ocupado,setOcupado]=useState(false);
 async function bajar(a){setOcupado(true);try{await descargar(`${ruta}/${a.id_archivo}/descargar`,`archivo-${a.id_archivo}.${a.formato}`);}catch(e){toast(e.message,'error');}finally{setOcupado(false);}}
 return <section className="tarjeta tarjeta-pad"><h3>Fotografías privadas</h3>{r.cargando ? <p>Cargando...</p> : r.error ? <button type="button" onClick={r.recargar}>Reintentar</button> : !r.datos?.length ? <p>Sin archivos adjuntos.</p> : r.datos.map(a=><p key={a.id_archivo} style={{overflowWrap:'anywhere'}}>{a.nombre_original} <button type="button" className="btn sec sm" disabled={ocupado} onClick={()=>bajar(a)}>Descargar</button></p>)}</section>;
}
