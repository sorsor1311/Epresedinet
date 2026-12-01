import React from 'react';
import { api, fechaCorta } from '../api.js';
import { usePeticion } from '../ui.jsx';
import Tabla from './Tabla.jsx';
import { Cab } from './Shell.jsx';

export default function Personas({ clave }) {
  const clientes = clave === 'clientes';
  const r = usePeticion(() => api(clientes ? '/atencion/interesados' : '/propietarios'), [clave]);
  return <div>
    <Cab titulo={clientes ? 'Clientes e interesados' : 'Propietarios'} sub="Consulta de registros internos, sin cuentas de acceso"/>
    <Tabla cargando={r.cargando} filas={r.datos} vacio="Todavía no hay registros"
      columnas={[{ t: 'Nombre', f: p => <b>{p.nombre}</b> }, { t: 'Correo', f: p => p.correo || '—' }, { t: 'Teléfono', f: p => p.telefono || '—' }, ...(clientes ? [{ t: 'Ocupación', f: p => p.ocupacion }, { t: 'Citas', f: p => p.citas }, { t: 'Última cita', f: p => p.ultima_cita ? fechaCorta(p.ultima_cita) : '—' }] : [])]}/>
  </div>;
}
