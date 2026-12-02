import React, { useState } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { api, sesion } from '../api.js';
import { Campo } from '../ui.jsx';

export default function Acceso({ onEntrar, modo, token }) {
  const [mensaje, setMensaje] = useState('');
  const [recuperar, setRecuperar] = useState(false);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  async function enviar(e) {
    e.preventDefault(); setError(''); setOcupado(true);
    try { onEntrar(await api('/auth/login', { metodo: 'POST', cuerpo: Object.fromEntries(new FormData(e.currentTarget)), token: '' })); }
    catch (err) { setError(err.message); } finally { setOcupado(false); }
  }
  async function seguridad(e) {
    e.preventDefault(); setOcupado(true); setError(''); setMensaje('');
    const datos = Object.fromEntries(new FormData(e.currentTarget));
    try {
      if (modo === 'password' && datos.nueva !== datos.repetir) throw new Error('Las contraseñas no coinciden');
      await api(modo === 'correo' ? '/auth/email/confirmar' : modo === 'password' ? '/auth/restablecer' : '/auth/recuperar', {metodo:'POST', token:'', cuerpo:{...datos,token}});
      if (modo) sesion.cerrar();
      setMensaje(modo ? 'Operación completada. Puedes iniciar sesión.' : 'Si la cuenta está habilitada, recibirás instrucciones por correo.');
    } catch(e) { setError(e.message); } finally { setOcupado(false); }
  }
  if (recuperar || ['correo','password'].includes(modo)) return <div className="acceso"><div className="acceso-form"><div className="caja">
    <h1>{modo === 'correo' ? 'Confirmar correo' : 'Recuperar contraseña'}</h1>
    {!mensaje && <form className="form-col" onSubmit={seguridad}>
      {!modo && <Campo etiqueta="Correo electrónico"><input name="correo" type="email" required/></Campo>}
      {modo === 'password' && <><Campo etiqueta="Nueva contraseña"><input name="nueva" type="password" minLength={8} required autoComplete="new-password"/></Campo><Campo etiqueta="Repetir contraseña"><input name="repetir" type="password" minLength={8} required autoComplete="new-password"/></Campo></>}
      {modo === 'correo' && <p>Confirma que deseas cambiar el correo de tu cuenta.</p>}
      <button className="btn" disabled={ocupado}>{ocupado ? 'Procesando...' : 'Confirmar'}</button>
    </form>}
    {error && <p role="alert">{error}</p>}{mensaje && <p role="status">{mensaje}</p>}
    <a href="#/acceso" onClick={e=>{if(modo && mensaje){e.preventDefault();location.hash='/acceso';location.reload();return;}setRecuperar(false);setMensaje('');setError('');}}>Volver al acceso</a>
  </div></div></div>;
  return <div className="acceso">
    <div className="acceso-lado"><span className="ceja" style={{ color: '#f3cd7f' }}>Portal EPRESEDI</span><h2>Gestiona tu inmobiliaria desde un solo lugar.</h2>
      <p>Administradores y asesores acceden a su calendario, las solicitudes de clientes y el inventario.</p>
      <ul style={{ listStyle: 'none', padding: 0 }}>{['Calendario de citas por asesor', 'Asignación automática equilibrada', 'Historial y recomendaciones'].map(t => <li key={t}><CheckCircle2 size={16} style={{ verticalAlign: -3, marginRight: 8, color: '#64bbca' }}/>{t}</li>)}</ul></div>
    <div className="acceso-form"><div className="caja">
      <h1>Acceso del personal</h1>
      <p className="sub">Ingresa con tu correo y contraseña.</p>
      <form className="form-col" onSubmit={enviar}>
        <Campo etiqueta="Correo electrónico"><input type="email" name="correo" required autoComplete="email"/></Campo>
        <Campo etiqueta="Contraseña"><input type="password" name="password" required autoComplete="current-password"/></Campo>
        {error && <p role="alert" style={{ color: 'var(--danger)', fontSize: 14 }}>{error}</p>}
        <button className="btn lg block" disabled={ocupado}>{ocupado ? 'Procesando…' : 'Entrar'} <ArrowRight size={18}/></button>
      </form><button type="button" className="btn ghost" onClick={()=>{setRecuperar(true);setError('');}}>¿Olvidaste tu contraseña?</button></div></div>
  </div>;
}
