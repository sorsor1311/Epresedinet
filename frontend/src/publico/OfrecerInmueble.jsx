import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle, Copy, Send } from 'lucide-react';
import { api } from '../api.js';
import { Modal, Campo, useToast } from '../ui.jsx';

const INICIAL = {
  nombre: '',
  correo: '',
  telefono: '',
  modalidad: 'venta',
  fk_tipo_propiedad: '',
  municipio: '',
  barrio: '',
  direccion: '',
  area_m2: '',
  habitaciones: '',
  banos: '',
  parqueaderos: '',
  precio_esperado: '',
  detalle: '',
  consentimiento: false
};

export default function OfrecerInmueble({ onCerrar }) {
  const toast = useToast();
  const [datos, setDatos] = useState(INICIAL);
  const [tipos, setTipos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState(null);
  const enviando = useRef(false);
  const [fotografias, setFotografias] = useState([]);
  const [documentos, setDocumentos] = useState([]);

  const totalBytes = [...fotografias, ...documentos]
    .reduce((total, archivo) => total + archivo.size, 0);

  useEffect(() => {
    let vigente = true;

    api('/tipos-propiedad', { token: '' })
      .then(r => {
        if (vigente) setTipos(r);
      })
      .catch(e => {
        if (vigente) setError(e.message);
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });

    return () => { vigente = false; };
  }, []);

  function cambiar(campo, valor) {
    setDatos(d => ({ ...d, [campo]: valor }));
  }

  function entrada(campo, etiqueta, opciones = {}) {
    return (
      <Campo etiqueta={etiqueta}>
        <input
          className="input"
          value={datos[campo]}
          onChange={e => cambiar(campo, e.target.value)}
          {...opciones}
        />
      </Campo>
    );
  }

  function seleccionarArchivos(e, categoria) {
    const nuevos = Array.from(e.target.files || []);
    e.target.value = '';

    const esFoto = categoria === 'fotografias';
    const actuales = esFoto ? fotografias : documentos;
    const maximo = esFoto ? 10 : 5;
    const formatos = esFoto
      ? /\.(jpe?g|png|webp)$/i
      : /\.(pdf|jpe?g|png)$/i;

    const lista = [...actuales, ...nuevos];

    if (lista.length > maximo) {
      setError(`Puedes adjuntar maximo ${maximo} archivos en esta categoria.`);
      return;
    }

    for (const archivo of nuevos) {
      if (!formatos.test(archivo.name)) {
        setError('Formato no permitido: ' + archivo.name);
        return;
      }

      if (!archivo.size || archivo.size > 5 * 1024 * 1024) {
        setError('Cada archivo debe pesar entre 1 byte y 5 MB.');
        return;
      }
    }

    const total = totalBytes + nuevos.reduce(
      (suma, archivo) => suma + archivo.size, 0
    );

    if (total > 25 * 1024 * 1024) {
      setError('Los archivos no pueden superar 25 MB en total.');
      return;
    }

    if (esFoto) setFotografias(lista);
    else setDocumentos(lista);

    setError('');
  }

  function quitarArchivo(categoria, indice) {
    const actualizar = categoria === 'fotografias'
      ? setFotografias : setDocumentos;

    actualizar(lista => lista.filter((_, i) => i !== indice));
    setError('');
  }

  async function enviar(e) {
    e.preventDefault();

    if (enviando.current) return;

    if (!datos.consentimiento) {
      setError('Debes autorizar el tratamiento de datos personales.');
      return;
    }

    enviando.current = true;
    setOcupado(true);
    setError('');

    try {
      const cuerpo = { ...datos };

      for (const campo of [
        'fk_tipo_propiedad', 'area_m2',
        'habitaciones', 'banos',
        'parqueaderos', 'precio_esperado'
      ]) {
        cuerpo[campo] = datos[campo] === ''
          ? null : Number(datos[campo]);
      }

      let contenido = cuerpo;

      if (fotografias.length || documentos.length) {
        const formulario = new FormData();

        for (const [campo, valor] of Object.entries(cuerpo)) {
          formulario.append(
            campo,
            valor == null ? '' : String(valor)
          );
        }

        for (const archivo of fotografias) {
          formulario.append('fotografias', archivo);
        }

        for (const archivo of documentos) {
          formulario.append('documentos', archivo);
        }

        contenido = formulario;
      }

      const r = await api('/atencion/ofertas', {
        metodo: 'POST',
        token: '',
        cuerpo: contenido
      });

      setResultado(r);
      toast('Ofrecimiento registrado correctamente', 'ok');

    } catch (e) {
      setError(e.message);
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(resultado.codigo);
      toast('Codigo copiado', 'ok');
    } catch {
      toast('Selecciona y copia el codigo manualmente', 'info');
    }
  }

  return (
    <Modal
      titulo={resultado
        ? '¡Ofrecimiento recibido!'
        : 'Ofrece tu inmueble'}
      subtitulo={resultado
        ? 'Guarda tu codigo de seguimiento'
        : 'Vende, arrienda o administra tu inmueble con EPRESEDI'}
      ancho={740}
      onCerrar={() => {
        if (!enviando.current) onCerrar();
      }}
    >
      {resultado ? (
        <div style={{ textAlign: 'center', padding: 20 }}>
          <CheckCircle size={48} color="#16a34a"/>
          <h3 style={{ marginTop: 12 }}>
            Solicitud registrada correctamente
          </h3>

          <p style={{ margin: '12px 0' }}>
            Nuestro equipo revisara tu ofrecimiento
            y se pondra en contacto contigo para
            coordinar el proceso de evaluacion.
          </p>

          <div className="tarjeta tarjeta-pad">
            <small>Codigo de seguimiento</small>
            <h2 style={{
              margin: '10px 0',
              overflowWrap: 'anywhere'
            }}>
              {resultado.codigo}
            </h2>

            <button
              type="button"
              className="btn sec"
              onClick={copiar}
            >
              <Copy size={16}/> Copiar codigo
            </button>
          </div>

          <p style={{ margin: '16px 0' }}>
            Puedes consultar el estado de tu solicitud
            desde el asistente de EPRESEDI.
            No necesitas crear una cuenta.
          </p>

          <button className="btn block" onClick={onCerrar}>
            Entendido
          </button>
        </div>
      ) : (
        <form onSubmit={enviar}>
          <fieldset disabled={ocupado} style={{
            border: 0, padding: 0, minWidth: 0
          }}>
            <h3 style={{ marginBottom: 12 }}>
              Datos de contacto
            </h3>

            {entrada('nombre', 'Nombre completo', {
              required: true, maxLength: 100
            })}

            {entrada('correo', 'Correo electronico', {
              required: true, type: 'email', maxLength: 150
            })}

            {entrada('telefono', 'Telefono', {
              required: true,
              inputMode: 'numeric',
              pattern: '[0-9]{10}',
              maxLength: 10
            })}

            <h3 style={{ margin: '20px 0 12px' }}>
              Informacion del inmueble
            </h3>

            <Campo etiqueta="¿Que deseas hacer con tu inmueble?">
              <select
                className="input"
                value={datos.modalidad}
                onChange={e => cambiar('modalidad', e.target.value)}
              >
                <option value="venta">Vender</option>
                <option value="arriendo">Arrendar</option>
                <option value="administracion">Administrar</option>
              </select>
            </Campo>

            <Campo etiqueta="Tipo de inmueble">
              <select
                className="input"
                required
                disabled={cargando}
                value={datos.fk_tipo_propiedad}
                onChange={e => cambiar(
                  'fk_tipo_propiedad', e.target.value
                )}
              >
                <option value="">
                  {cargando ? 'Cargando...' : 'Selecciona'}
                </option>

                {tipos.map(t => (
                  <option
                    key={t.id_tipo_propiedad}
                    value={t.id_tipo_propiedad}
                  >
                    {t.nombre}
                  </option>
                ))}
              </select>
            </Campo>

            {entrada('municipio', 'Municipio', {
              required: true, maxLength: 100
            })}

            {entrada('barrio', 'Barrio o sector', {
              required: true, maxLength: 100
            })}

            {entrada('direccion', 'Direccion', {
              required: true, maxLength: 250
            })}

            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: 12
            }}>
              {entrada('area_m2', 'Area en m2', {
                type: 'number', min: '0.01',
                max: '99999999.99', step: '0.01'
              })}

              {entrada('habitaciones', 'Habitaciones', {
                type: 'number', min: 0, max: 1000
              })}

              {entrada('banos', 'Baños', {
                type: 'number', min: 0, max: 1000
              })}

              {entrada('parqueaderos', 'Parqueaderos', {
                type: 'number', min: 0, max: 1000
              })}
            </div>

            {entrada(
              'precio_esperado',
              datos.modalidad === 'arriendo'
                ? 'Canon mensual esperado (COP)'
                : 'Precio esperado (COP)',
              {
                type: 'number', min: 0,
                max: '999999999999.99', step: '0.01'
              }
            )}

            <Campo etiqueta="Descripcion del inmueble">
              <textarea
                className="input"
                rows={4}
                required
                maxLength={1000}
                value={datos.detalle}
                onChange={e => cambiar('detalle', e.target.value)}
                placeholder="Describe las caracteristicas y el estado del inmueble."
              />
            </Campo>

            <h3 style={{ margin: '20px 0 12px' }}>
              Archivos del inmueble
            </h3>

            <p style={{ fontSize: 13, marginBottom: 12 }}>
              Puedes adjuntar fotografías y documentos
              relacionados con tu inmueble. Estos archivos
              serán privados y estarán disponibles únicamente
              para el personal autorizado de EPRESEDI.
            </p>

            {[
              {
                campo: 'fotografias',
                titulo: 'Fotografías',
                archivos: fotografias,
                maximo: 10,
                formatos: '.jpg,.jpeg,.png,.webp'
              },
              {
                campo: 'documentos',
                titulo: 'Documentos',
                archivos: documentos,
                maximo: 5,
                formatos: '.pdf,.jpg,.jpeg,.png'
              }
            ].map(grupo => (
              <div
                key={grupo.campo}
                className="tarjeta tarjeta-pad"
                style={{ marginBottom: 12 }}
              >
                <Campo etiqueta={
                  `${grupo.titulo} (${grupo.archivos.length}/${grupo.maximo})`
                }>
                  <input
                    className="input"
                    type="file"
                    multiple
                    accept={grupo.formatos}
                    disabled={
                      grupo.archivos.length >= grupo.maximo
                    }
                    onChange={e =>
                      seleccionarArchivos(e, grupo.campo)
                    }
                  />
                </Campo>

                <small>
                  Opcional. Máximo 5 MB por archivo.
                </small>

                {grupo.archivos.map((archivo, i) => (
                  <div
                    key={i}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '10px 0'
                    }}
                  >
                    <div style={{
                      minWidth: 0,
                      overflowWrap: 'anywhere'
                    }}>
                      <strong style={{ fontSize: 13 }}>
                        {archivo.name}
                      </strong>
                      <div style={{ fontSize: 12 }}>
                        {(archivo.size / 1024).toFixed(1)} KB
                      </div>
                    </div>

                    <button
                      type="button"
                      className="btn sec"
                      onClick={() =>
                        quitarArchivo(grupo.campo, i)
                      }
                    >
                      Quitar
                    </button>
                  </div>
                ))}
              </div>
            ))}

            <small>
              Espacio utilizado: {(totalBytes / 1048576).toFixed(2)}
              {' / 25 MB'}
            </small>

            <label style={{
              display: 'flex',
              gap: 10,
              alignItems: 'flex-start',
              margin: '18px 0'
            }}>
              <input
                type="checkbox"
                required
                checked={datos.consentimiento}
                onChange={e => cambiar(
                  'consentimiento', e.target.checked
                )}
              />
              <span>
                Autorizo a EPRESEDI S.A.S. a tratar mis
                datos personales para gestionar este
                ofrecimiento y contactarme.
              </span>
            </label>

            {error && (
              <p role="alert" style={{
                color: '#dc2626',
                marginBottom: 12
              }}>
                {error}
              </p>
            )}

            <button
              className="btn block"
              type="submit"
              disabled={ocupado || cargando || !tipos.length}
            >
              <Send size={16}/>
              {ocupado ? 'Enviando...' : 'Enviar ofrecimiento'}
            </button>
          </fieldset>
        </form>
      )}
    </Modal>
  );
}