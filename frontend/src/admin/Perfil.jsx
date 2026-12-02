import React, { useState } from 'react';
import { api, subir, urlFoto } from '../api.js';
import { Campo, Cargando, usePeticion, useToast } from '../ui.jsx';
import { Cab } from './Shell.jsx';

/** Perfil y cambio de contraseña (todos los roles). */
export default function Perfil({ onActualizado, embebido = false }) {
  const toast = useToast();
  const r = usePeticion(() => api('/auth/me'), []);
  const [ocupado, setOcupado] = useState(false);
  const [subiendoFoto, setSubiendoFoto] = useState(false);

  async function cambiarFoto(archivo) {
    if (!archivo) return;

    if (archivo.size > 5 * 1024 * 1024)
      return toast('La fotografia debe pesar maximo 5 MB', 'error');

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(archivo.type))
      return toast('Selecciona una imagen JPG, PNG o WebP', 'error');

    setSubiendoFoto(true);

    try {
      const datos = new FormData();
      datos.append('foto', archivo);

      const d = await subir('/auth/foto', datos);

      onActualizado?.({ ...r.datos, foto_url: d.foto_url });
      r.recargar();
      toast('Fotografia actualizada');
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setSubiendoFoto(false);
    }
  }

  async function eliminarFoto() {
    if (!window.confirm('Deseas eliminar tu fotografia de perfil?')) return;

    setSubiendoFoto(true);

    try {
      await api('/auth/foto', { metodo: 'DELETE' });
      onActualizado?.({ ...r.datos, foto_url: null });
      r.recargar();
      toast('Fotografia eliminada');
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setSubiendoFoto(false);
    }
  }
  if (r.cargando) return <Cargando/>;
  if (r.error || !r.datos) return <p role="alert">No se pudo consultar el perfil. <button onClick={r.recargar}>Reintentar</button></p>;
  const p = r.datos, tienePerfil = p.rol !== 'Administrador';
  async function guardar(e) {
    e.preventDefault(); setOcupado(true);
    try { const d = await api('/auth/me', { metodo: 'PUT', cuerpo: Object.fromEntries(new FormData(e.currentTarget)) }); toast('Perfil actualizado'); onActualizado?.(d); r.recargar(); } catch (err) { toast(err.message, 'error'); } finally { setOcupado(false); }
  }
  async function clave(e) {
    e.preventDefault(); const f = e.currentTarget; const d = Object.fromEntries(new FormData(f));
    if (d.nueva !== d.repetir) return toast('Las contraseñas nuevas no coinciden', 'error');
    try { await api('/auth/password', { metodo: 'PUT', cuerpo: { actual: d.actual, nueva: d.nueva } }); toast('Contraseña actualizada'); f.reset(); window.dispatchEvent(new Event('sesion-expirada')); } catch (err) { toast(err.message, 'error'); }
  }
  async function correo(e) {
    e.preventDefault(); const f=e.currentTarget; setOcupado(true);
    try { await api('/auth/email',{metodo:'PUT',cuerpo:Object.fromEntries(new FormData(f))}); toast('Revisa tu nuevo correo para confirmar el cambio'); f.reset(); } catch(e){toast(e.message,'error');} finally{setOcupado(false);}
  }
  return <div>
    {!embebido && <Cab titulo="Mi perfil" sub={`${p.correo} · ${p.rol === 'Agente' ? 'Asesor' : p.rol}`}/>}
        <div className="cd" style={{ marginBottom: 20 }}>
      <div className="cd-h">
        <h3>Fotografía de perfil</h3>
      </div>
      <div className="cd-b" style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 20
      }}>
        <div style={{
          width: 100,
          height: 100,
          borderRadius: '50%',
          overflow: 'hidden',
          background: '#2563eb',
          color: '#fff',
          display: 'grid',
          placeItems: 'center',
          fontSize: 36,
          fontWeight: 700,
          flexShrink: 0
        }}>
          {p.foto_url
            ? <img src={urlFoto(p.foto_url)} alt="Foto de perfil"
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}/>
            : String(p.nombre || p.usuario)[0]?.toUpperCase()}
        </div>

        <div style={{ flex: 1 }}>
          <h3 style={{ margin: '0 0 6px' }}>{p.nombre || p.usuario}</h3>
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>
            JPG, PNG o WebP. Máximo 5 MB.
          </p>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <label className="btn" style={{
              cursor: subiendoFoto ? 'wait' : 'pointer'
            }}>
              {subiendoFoto ? 'Procesando...' : 'Cambiar fotografía'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                disabled={subiendoFoto}
                onChange={e => {
                  const archivo = e.target.files?.[0];
                  e.target.value = '';
                  cambiarFoto(archivo);
                }}
              />
            </label>

            {p.foto_url && <button
              type="button"
              className="btn sec"
              disabled={subiendoFoto}
              onClick={eliminarFoto}>
              Eliminar fotografía
            </button>}
          </div>
        </div>
      </div>
    </div>
    <div className="cols c11" style={embebido ? { gridTemplateColumns: '1fr 1fr' } : undefined}>
      <div className="cd"><div className="cd-h"><h3>Datos personales</h3></div><form className="cd-b form-col" onSubmit={guardar}>
        <Campo etiqueta="Usuario"><input value={p.usuario} disabled/></Campo><Campo etiqueta="Correo electrónico"><input value={p.correo} disabled/></Campo>
        {tienePerfil && <><Campo etiqueta="Nombre completo"><input name="nombre" required defaultValue={p.nombre}/></Campo>
          <Campo etiqueta="Teléfono"><input name="telefono" required pattern="[0-9]{10}" defaultValue={p.telefono}/></Campo>
          {p.rol === 'Cliente' && <Campo etiqueta="Profesión"><input name="profesion" required defaultValue={p.profesion}/></Campo>}
          <div><button className="btn" disabled={ocupado}>Guardar cambios</button></div></>}
        {!tienePerfil && <p style={{ color: 'var(--muted)', fontSize: 13.5 }}>Las cuentas de administrador no tienen datos de perfil adicionales.</p>}</form></div>
      <div className="cd"><div className="cd-h"><h3>Cambiar contraseña</h3></div><form className="cd-b form-col" onSubmit={clave}>
        <Campo etiqueta="Contraseña actual"><input name="actual" type="password" required autoComplete="current-password"/></Campo>
        <Campo etiqueta="Nueva contraseña" ayuda="Mínimo 8 caracteres"><input name="nueva" type="password" minLength={8} required autoComplete="new-password"/></Campo>
        <Campo etiqueta="Repite la nueva contraseña"><input name="repetir" type="password" minLength={8} required autoComplete="new-password"/></Campo>
        <div><button className="btn">Actualizar contraseña</button></div></form></div>
    </div>
    <div className="cd" style={{marginTop:20}}><div className="cd-h"><h3>Cambiar correo electrónico</h3></div><form className="cd-b form-col" onSubmit={correo}>
      <Campo etiqueta="Nuevo correo"><input name="correo" type="email" maxLength={150} required/></Campo>
      <Campo etiqueta="Contraseña actual"><input name="actual" type="password" required autoComplete="current-password"/></Campo>
      <p>Tu correo actual seguirá activo hasta que confirmes el nuevo.</p>
      <button className="btn" disabled={ocupado}>Enviar verificación</button>
    </form></div></div>;
}
