import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LogIn, LogOut, Menu, X, ShieldAlert, Heart, UserRound, LayoutDashboard } from 'lucide-react';
import './styles.css';
import './panel.css';
import { api, sesion } from './api.js';
import { ProveedorToast, useToast, Vacio, Modal, Campo, Tema } from './ui.jsx';
import { useFavoritos } from './favoritos.js';
import Servicios from './publico/Servicios.jsx';
import Inicio from './publico/Inicio.jsx';
import Catalogo from './publico/Catalogo.jsx';
import Asistente from './publico/Asistente.jsx';
import Acceso from './publico/Acceso.jsx';
import Cuenta from './publico/Cuenta.jsx';
import Panel from './admin/Panel.jsx';

const TIPOS_BASE = { 1: 'Casa', 2: 'Apartamento', 3: 'Lote', 4: 'Local' };
const usaPanel = u => !!u && ['Administrador', 'Agente'].includes(u.rol);
const rutaActual = () => location.hash.replace(/^#\/?/, '') || 'inicio';


function App() {
  const toast = useToast();
  const fav = useFavoritos();
  const [ruta, setRuta] = useState(rutaActual);
  const [usuario, setUsuario] = useState(() => { const guardado = sesion.usuario(); if (guardado && !usaPanel(guardado)) { sesion.cerrar(); return null; } return guardado; });
  const [propiedades, setPropiedades] = useState([]);
  const [tipos, setTipos] = useState(TIPOS_BASE);
  const [cargando, setCargando] = useState(true);
  const [menu, setMenu] = useState(false);
  const [filtros, setFiltros] = useState({});

  useEffect(() => { const f = () => { setRuta(rutaActual()); setMenu(false); window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  useEffect(() => {
    Promise.all([api('/propiedades', { token: '' }), api('/tipos-propiedad', { token: '' })])
      .then(([p, t]) => { setPropiedades(p); setTipos(Object.fromEntries(t.map(x => [x.id_tipo_propiedad, x.nombre]))); })
      .catch(e => toast(e.message, 'error')).finally(() => setCargando(false));
  }, [toast]);
  useEffect(() => { if (usuario && !usuario.nombre) api('/auth/me').then(p => actualizarPerfil(p)).catch(() => {}); /* eslint-disable-next-line */ }, []);

  const salir = useCallback((aviso = 'Sesión cerrada') => { sesion.cerrar(); setUsuario(null); location.hash = '/inicio'; if (aviso) toast(aviso, 'info'); }, [toast]);
  useEffect(() => { const f = () => salir('Tu sesión expiró. Inicia sesión de nuevo.'); window.addEventListener('sesion-expirada', f); return () => window.removeEventListener('sesion-expirada', f); }, [salir]);

  const actualizarPerfil = p => setUsuario(u => { const nuevo = { ...(u || {}), nombre: p.nombre, correo: p.correo, foto_url: p.foto_url }; sessionStorage.setItem('usuario', JSON.stringify(nuevo)); return nuevo; });
  const ir = (destino, f = {}) => { setFiltros(f); location.hash = '/' + destino; };
  const irPanel = s => { location.hash = '/panel/' + s; };
  const entrar = async ({ token, usuario: u }) => {
    sesion.guardar(token, u);
    let completo = u;
    try { const p = await api('/auth/me', { token }); completo = { ...u, nombre: p.nombre, correo: p.correo, foto_url: p.foto_url }; sesion.guardar(token, completo); } catch { /* usa los datos básicos */ }
    setUsuario(completo); toast(`Bienvenido/a, ${completo.nombre || completo.usuario}`);
    location.hash = '/panel/resumen';
  };

  const [raiz, sub, tokenAcceso] = ruta.split('/');
  const enlaceCuenta = raiz === 'acceso' && ['correo','password'].includes(sub);
  const enPanel = raiz === 'panel' || raiz === 'admin';
  useEffect(() => { if (usaPanel(usuario) && !enPanel && !enlaceCuenta) location.hash = '/panel/resumen'; }, [usuario, enPanel, enlaceCuenta]);
  if (enlaceCuenta) return <Acceso key={ruta} modo={sub} token={tokenAcceso} onEntrar={entrar}/>;
  if (enPanel || usaPanel(usuario)) {
    return usaPanel(usuario)
      ? <Panel usuario={usuario} seccion={enPanel ? sub : 'resumen'} ir={irPanel} onSalir={() => salir()} irSitio={() => irPanel('resumen')} onPerfil={actualizarPerfil}/>
      : <div className="contenedor" style={{ paddingTop: 80 }}><Vacio icono={ShieldAlert} titulo="Acceso restringido" texto="Esta sección es solo para el personal de EPRESEDI."><button className="btn" onClick={() => ir('acceso')}>Iniciar sesión</button></Vacio></div>;
  }
  const enlaces = [['inicio', 'Inicio'], ['propiedades', 'Propiedades'], ['servicios', 'Servicios'], ['asistente', 'Asistente']];
  return <div className="app">
    <header className="cab"><div className="contenedor cab-in">
      <button className="marca" onClick={() => ir('inicio')} aria-label="Ir al inicio"><img src="/epresedi-logo.png" alt="Logo EPRESEDI"/><span><b>EPRESEDI</b><small>GESTIÓN INMOBILIARIA</small></span></button>
      <nav className={'nav' + (menu ? ' abierto' : '')} aria-label="Principal">
        {enlaces.map(([k, t]) => <a key={k} href={'#/' + k} className={raiz === k ? 'activo' : ''}>{t}</a>)}
        {usaPanel(usuario) && <a href="#/panel/resumen"><LayoutDashboard size={15}/> Mi panel</a>}
      </nav>
      <div className="cab-acc"><Tema/>
        <a className="btn ghost sm" href="#/cuenta/lista" title="Mi lista de interés" aria-label="Mi lista de interés" style={{ position: 'relative' }}><Heart size={18}/>{fav.ids.length > 0 && <span style={{ position: 'absolute', top: -2, right: -2, background: '#c0392b', color: '#fff', borderRadius: 9, fontSize: 10, fontWeight: 700, padding: '0 5px' }}>{fav.ids.length}</span>}</a>
        {usuario ? <button className="btn sec sm" onClick={() => salir()}><LogOut size={16}/> Salir</button> : <button className="btn sm" onClick={() => ir('acceso')}><LogIn size={16}/> Ingresar</button>}</div>
      <button className="btn ghost icono menu-mov" onClick={() => setMenu(!menu)} aria-label="Menú">{menu ? <X size={22}/> : <Menu size={22}/>}</button>
    </div></header>
    <main>
      {raiz === 'inicio' && <Inicio propiedades={propiedades} tipos={tipos} ir={ir}/>}
      {raiz === 'propiedades' && <Catalogo key={JSON.stringify(filtros)} propiedades={propiedades} tipos={tipos} cargando={cargando} filtroInicial={filtros}/>}
      {raiz === 'servicios' && <Servicios/>}
      {raiz === 'asistente' && <Asistente tipos={tipos}/>}
      {raiz === 'acceso' && <Acceso onEntrar={entrar}/>}
      {raiz === 'cuenta' && <Cuenta usuario={usuario} tab={sub} ir={ir} propiedades={propiedades} tipos={tipos} onPerfil={actualizarPerfil}/>}
      {!['inicio', 'propiedades', 'asistente', 'acceso', 'cuenta', 'servicios'].includes(raiz) && <div className="contenedor"><Vacio titulo="Página no encontrada"><button className="btn" onClick={() => ir('inicio')}>Volver al inicio</button></Vacio></div>}
    </main>
    <footer className="pie"><div className="contenedor pie-in">
      <div className="marca"><img src="/epresedi-logo.png" alt="" style={{ width: 40, height: 40 }}/><span><b>EPRESEDI S.A.S.</b><small>EMPRESA PRESTADORA DE SERVICIOS DIVERSOS</small></span></div>
      <p>© {new Date().getFullYear()} EPRESEDI S.A.S. Todos los derechos reservados.</p></div></footer>
  </div>;
}

createRoot(document.getElementById('root')).render(<ProveedorToast><App/></ProveedorToast>);
