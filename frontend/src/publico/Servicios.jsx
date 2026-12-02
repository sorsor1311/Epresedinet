import React, { useState } from 'react';
import { api } from '../api.js';
import { Modal, Campo } from '../ui.jsx';
import OfrecerInmueble from './OfrecerInmueble.jsx';
export const SERVICIOS = [
  [
    "Servicios inmobiliarios",
    [
      "Administración de inmuebles",
      "Arriendo (requisitos del proceso)",
      "Compra y venta de inmuebles"
    ]
  ],
  [
    "Trámites",
    [
      "Presupuesto de obra",
      "Avalúos",
      "Desenglobe",
      "Escrituras",
      "Sucesión",
      "Certificado de libertad y tradición",
      "Compraventa (trámite)"
    ]
  ],
  [
    "Mantenimiento",
    [
      "Reparaciones locativas",
      "Plomería y reparaciones hidráulicas",
      "Instalaciones y reparaciones eléctricas",
      "Pintura y resanes",
      "Reparación de puertas, ventanas y cerraduras",
      "Adecuaciones y remodelaciones",
      "Mantenimiento de techos, pisos y paredes",
      "Reparaciones generales de infraestructura"
    ]
  ]
];


const SERVICIOS_INMUEBLE = new Set([
  'Administración de inmuebles',
  'Presupuesto de obra',
  'Avalúos',
  ...SERVICIOS[2][1]
]);

export function SolicitarServicio({ servicio, onCerrar }) {
  const [ocupado, setOcupado] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState('');
  const [copiado, setCopiado] = useState(false);

  const mantenimiento = SERVICIOS[2][1].includes(servicio);
  const requiereInmueble = SERVICIOS_INMUEBLE.has(servicio);

  async function enviar(e) {
    e.preventDefault();

    if (ocupado) return;

    const datos = new FormData(e.currentTarget);

    const cuerpo = {
      ...Object.fromEntries(datos),
      servicio,
      consentimiento: datos.get('consentimiento') === 'on'
    };

    const fotos = datos.getAll('fotografias').filter(a => a.size);
    delete cuerpo.fotografias;
    if (fotos.length > 10 || fotos.some(a => a.size > 5*1024*1024) || fotos.reduce((n,a)=>n+a.size,0)>25*1024*1024) {
      setError('Máximo 10 fotos, 5 MB por foto y 25 MB en total.'); return;
    }
    let contenido = cuerpo;
    if (fotos.length) {
      contenido = new FormData();
      Object.entries(cuerpo).forEach(([k,v])=>contenido.append(k,String(v)));
      fotos.forEach(a=>contenido.append('fotografias',a));
    }
    setOcupado(true);
    setError('');

    try {
      const respuesta = await api('/atencion/servicios', {
        metodo: 'POST',
        token: '',
        cuerpo: contenido
      });

      setResultado(respuesta);
    } catch (e) {
      setError(e.message);
    } finally {
      setOcupado(false);
    }
  }

  async function copiarCodigo() {
    try {
      await navigator.clipboard.writeText(resultado.codigo);
      setCopiado(true);
    } catch {
      setCopiado(false);
      setError('Selecciona y copia el código manualmente.');
    }
  }

  return (
    <Modal
      titulo={resultado ? 'Solicitud recibida' : servicio}
      subtitulo={resultado
        ? 'Gracias por confiar en EPRESEDI'
        : 'Completa la información para atender tu solicitud'}
      ancho={620}
      onCerrar={onCerrar}
    >
      {resultado ? (
        <div className="form-col">
          <h3>¡Gracias por contactarnos!</h3>

          <p>
            Tu solicitud fue registrada correctamente.
            Nuestro equipo revisará la información
            y se pondrá en contacto contigo.
          </p>

          <div className="tarjeta tarjeta-pad"
               style={{ textAlign: 'center' }}>
            <p>Código de seguimiento</p>

            <h3 style={{
              userSelect: 'all',
              overflowWrap: 'anywhere',
              margin: '12px 0'
            }}>
              {resultado.codigo}
            </h3>

            <button
              type="button"
              className="btn sec"
              onClick={copiarCodigo}
            >
              {copiado ? 'Código copiado' : 'Copiar código'}
            </button>
          </div>

          <p>
            Conserva este código para consultar
            posteriormente el estado de tu solicitud.
          </p>

          {error && <p role="alert">{error}</p>}

          <button className="btn block" onClick={onCerrar}>
            Finalizar
          </button>
        </div>
      ) : (
        <form className="form-col" onSubmit={enviar}>
          <h3>Datos de contacto</h3>

          <Campo etiqueta="Nombre completo">
            <input
              name="nombre"
              autoComplete="name"
              required
              maxLength={120}
            />
          </Campo>

          <Campo etiqueta="Correo electrónico">
            <input
              name="correo"
              type="email"
              autoComplete="email"
              required
              maxLength={150}
            />
          </Campo>

          <Campo etiqueta="Teléfono">
            <input
              name="telefono"
              type="tel"
              autoComplete="tel"
              inputMode="numeric"
              required
              pattern="[0-9]{10}"
              maxLength={10}
              placeholder="Número de 10 dígitos"
            />
          </Campo>

          {requiereInmueble && (
            <>
              <h3>Información del inmueble</h3>

              <Campo etiqueta="Tipo de inmueble">
                <select name="tipo_inmueble" required>
                  <option value="">Seleccionar</option>
                  {[
                    'Casa', 'Apartamento', 'Local',
                    'Lote', 'Oficina', 'Bodega', 'Otro'
                  ].map(tipo => (
                    <option key={tipo} value={tipo}>
                      {tipo}
                    </option>
                  ))}
                </select>
              </Campo>

              <Campo etiqueta="Municipio">
                <input
                  name="municipio"
                  required
                  maxLength={100}
                />
              </Campo>

              <Campo etiqueta="Barrio o sector">
                <input
                  name="barrio"
                  required
                  maxLength={100}
                />
              </Campo>

              <Campo etiqueta="Dirección del inmueble">
                <input
                  name="direccion"
                  required
                  maxLength={250}
                />
              </Campo>

              <small style={{ color: 'var(--muted)' }}>
                Esta información será utilizada para
                gestionar tu solicitud. El inmueble
                no se publicará automáticamente
                en nuestro catálogo.
              </small>
            </>
          )}

          <Campo etiqueta="Descripción de la solicitud">
            <textarea
              name="detalle"
              required
              maxLength={1000}
              rows={5}
              placeholder="Cuéntanos qué servicio necesitas..."
            />
          </Campo>

          {mantenimiento && <Campo etiqueta="Fotografías privadas (opcionales)">
            <input type="file" name="fotografias" multiple accept="image/jpeg,image/png,image/webp"/>
            <small>Hasta 10 fotos, 5 MB cada una y 25 MB en total.</small>
          </Campo>}
          <label style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10
          }}>
            <input
              type="checkbox"
              name="consentimiento"
              required
            />
            <span>
              Autorizo el tratamiento de mis datos
              personales para gestionar y responder
              esta solicitud.
            </span>
          </label>

          {error && (
            <p role="alert" style={{ color: 'var(--danger, #dc2626)' }}>
              {error}
            </p>
          )}

          <button
            type="submit"
            className="btn block"
            disabled={ocupado}
          >
            {ocupado ? 'Enviando…' : 'Enviar solicitud'}
          </button>
        </form>
      )}
    </Modal>
  );
}


export function ConsultarServicio({ onCerrar }) {
  const [codigo, setCodigo] = useState('');
  const [resultado, setResultado] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  const mensajes = {
    'pendiente': 'Hemos recibido tu solicitud.',
    'en revisión': 'Estamos revisando tu información.',
    'en atención': 'Nuestro equipo está gestionando tu solicitud.',
    'pendiente de visita': 'Estamos coordinando una visita.',
    'visita confirmada': 'Tu visita ha sido programada.',
    'en cotización': 'Estamos preparando tu presupuesto.',
    'en ejecución': 'El servicio se encuentra en desarrollo.',
    'finalizada': 'Tu servicio ha sido completado.',
    'rechazada': 'La solicitud no fue aceptada. Contacta con nuestro equipo para más información.',
    'cancelada': 'La solicitud fue cancelada.',
    'cerrada': 'La solicitud se encuentra cerrada.'
  };

  async function consultar(e) {
    e.preventDefault();

    if (ocupado) return;

    setOcupado(true);
    setError('');
    setResultado(null);

    try {
      const datos = await api('/atencion/servicios/consulta', {
        metodo: 'POST',
        token: '',
        cuerpo: {
          codigo: codigo.trim().toUpperCase()
        }
      });

      setResultado(datos);
    } catch (e) {
      setError(e.message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Modal
      titulo="Consulta tu solicitud"
      subtitulo="Conoce el estado de tu servicio"
      onCerrar={onCerrar}
    >
      <form className="form-col" onSubmit={consultar}>
        <Campo etiqueta="Código de seguimiento">
          <input
            value={codigo}
            onChange={e => {
              setCodigo(e.target.value.toUpperCase());
              setResultado(null);
              setError('');
            }}
            placeholder="SER-XXXXXXXXXXXXXXXX"
            maxLength={20}
            pattern="SER-[A-Fa-f0-9]{16}"
            autoComplete="off"
            required
          />
        </Campo>

        <button
          type="submit"
          className="btn block"
          disabled={ocupado}
        >
          {ocupado ? 'Consultando…' : 'Consultar solicitud'}
        </button>

        {error && <p role="alert">{error}</p>}
      </form>

      {resultado && (
        <article
          className="tarjeta tarjeta-pad"
          style={{ marginTop: 18 }}
          aria-live="polite"
        >
          <small>Código de seguimiento</small>
          <p style={{ overflowWrap: 'anywhere' }}>
            <b>{resultado.codigo}</b>
          </p>

          <small>Estado actual</small>
          <h3 style={{ textTransform: 'capitalize' }}>
            {resultado.estado}
          </h3>

          <p>{mensajes[resultado.estado]}</p>

          <small>
            Registrada: {
              new Date(resultado.creada_en)
                .toLocaleDateString('es-CO')
            }
          </small>

          <p style={{ marginTop: 12 }}>
            Si necesitas información adicional,
            comunícate con nuestro equipo de atención.
          </p>
        </article>
      )}
    </Modal>
  );
}

export default function Servicios() {
 const [servicio, elegir] = useState('');
  const [consultar, setConsultar] = useState(false);
  const [ofrecer, setOfrecer] = useState(false);
  return <><div className="pagina-cab"><div className="contenedor"><span className="ceja">EPRESEDI S.A.S.</span><h1>Nuestros servicios</h1><p>Soluciones inmobiliarias, trámites y mantenimiento.</p><button className="btn" style={{marginTop:16, marginRight:10}} onClick={() => setOfrecer(true)}>Ofrecer mi inmueble</button><button className="btn sec" style={{marginTop:16}} onClick={() => setConsultar(true)}>Consultar mi solicitud</button></div></div><div className="contenedor" style={{ paddingBottom: 40 }}>{SERVICIOS.map(([categoria, servicios]) => <section className="seccion" key={categoria}><h2>{categoria}</h2><div className="rejilla-inm">{servicios.map(servicio => <article className="inm" key={servicio}><div className="inm-info"><h3>{servicio}</h3><button className="btn sec sm" onClick={() => { elegir(servicio); }}>Solicitar información</button></div></article>)}</div></section>)}</div>{ofrecer && <OfrecerInmueble onCerrar={() => setOfrecer(false)}/>} {consultar && <ConsultarServicio onCerrar={() => setConsultar(false)}/>}{servicio && <SolicitarServicio key={servicio} servicio={servicio} onCerrar={() => elegir('')}/>}</>;
}
