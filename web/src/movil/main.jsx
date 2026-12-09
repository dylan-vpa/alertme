import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { alertasBarrio, crearApi, origenServidor } from '../../../apps/movil/api.js';
import { avisar, habilitarAvisos } from '../../../apps/movil/notificaciones.js';
import icono from '../../public/favicon.svg?url';
import './movil.css';

const IP_LAN = (import.meta.env.ALERTME_LAN_IPS || '').split(',').filter(Boolean);
const PREF = 'alertme-movil';
const CLIMA = { inundacion: 'Inundación', deslizamiento: 'Deslizamiento', incendio_forestal: 'Incendio forestal' };

function leer(clave, defecto) {
  try { return JSON.parse(localStorage.getItem(clave)) ?? defecto; } catch { return defecto; }
}

function guardar(clave, valor) { localStorage.setItem(clave, JSON.stringify(valor)); }

function Conexion({ anterior, conectar }) {
  const [entrada, editar] = useState(anterior);
  const [error, informar] = useState('');
  const [validando, indicar] = useState(false);

  async function enviar(evento) {
    evento.preventDefault();
    informar('');
    indicar(true);
    try {
      const origen = origenServidor(entrada, IP_LAN);
      try { await crearApi(origen).validar(); }
      catch { throw new Error('No pudimos comprobar el servidor de AlertMe. Revisa la dirección y tu conexión a la red de la Alcaldía.'); }
      conectar(origen);
    } catch (e) { informar(e.message); }
    finally { indicar(false); }
  }

  return <section className="tarjeta">
    <h1>Conectar con el servidor de AlertMe</h1>
    <p>Usa la dirección que te entregó la Alcaldía para consultar el riesgo y los avisos de tu barrio.</p>
    <form onSubmit={enviar}>
      <label htmlFor="servidor">Dirección del servidor</label>
      <input id="servidor" type="url" inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} required
        value={entrada} placeholder={IP_LAN.length ? `http://${IP_LAN[0]}:4321` : 'https://'} onChange={(e) => editar(e.target.value)} />
      <button disabled={validando}>{validando ? 'Comprobando conexión…' : 'Conectar'}</button>
      {error && <p role="alert">{error}</p>}
    </form>
  </section>;
}

function Resumen({ datos }) {
  return <section className="tarjeta" aria-label="Resumen del barrio">
    <h2>{datos.barrio}</h2>
    <p>Riesgo del barrio <strong>{datos.nivel_texto}</strong></p>
    {datos.en_alerta ? <div className="alerta"><strong>Alerta por lluvia</strong>
      {datos.zonas.filter((zona) => zona.lluvia?.en_alerta).map((zona) => <p key={zona.id_zona}>{zona.lluvia.accion}</p>)}
    </div> : <p>Sin alerta de lluvia en la última lectura disponible.</p>}
    {datos.lluvia_codigo === 'CLIMA_SIN_DATOS'
      ? <p>Sin datos de clima: el servidor no pudo consultar Open-Meteo.</p>
      : datos.lluvia_fecha_hora && <p>Lluvia según Open-Meteo, consultada el {new Date(datos.lluvia_fecha_hora).toLocaleString('es-CO')}{datos.lluvia_desactualizada ? ' (desactualizada)' : ''}.</p>}
    {datos.consejos.map((consejo) => <details key={consejo.tipo_amenaza}>
      <summary>Qué hacer ante {CLIMA[consejo.tipo_amenaza]?.toLowerCase() ?? 'esta amenaza'}</summary>
      {Object.entries({ antes: 'Antes', durante: 'Durante', despues: 'Después' }).map(([momento, titulo]) => <div key={momento}>
        <h3>{titulo}</h3><ul>{consejo[momento].map((paso) => <li key={paso}>{paso}</li>)}</ul>
      </div>)}
    </details>)}
    {datos.nota && <p className="nota">{datos.nota}</p>}
  </section>;
}

function Ciudadania({ origen, cambiar }) {
  const clave = `${PREF}:${origen}`;
  const [preferencias, actualizar] = useState(() => leer(clave, { barrio: '', avisos: false }));
  const { barrio, avisos } = preferencias;
  const [barrios, listar] = useState(null);
  const [datos, mostrar] = useState(null);
  const [errorLista, informarLista] = useState('');
  const [errorBarrio, informarBarrio] = useState('');
  const [estadoAvisos, informarAvisos] = useState('');
  const [intento, reintentar] = useState(0);

  function elegir(nuevas) {
    guardar(clave, nuevas);
    actualizar(nuevas);
  }

  useEffect(() => {
    const control = new AbortController();
    crearApi(origen).barrios(control.signal).then((lista) => { listar(lista); informarLista(''); }).catch(() => {
      if (!control.signal.aborted) informarLista('No pudimos cargar los barrios. Revisa la conexión con la Alcaldía.');
    });
    return () => control.abort();
  }, [origen, intento]);

  useEffect(() => {
    if (!barrio) return;
    const control = new AbortController();
    const api = crearApi(origen);
    const registro = `${clave}:alertas:${barrio}`;
    let consultando = false;

    async function consultar() {
      if (document.hidden || consultando) return;
      consultando = true;
      try {
        const resumen = await api.barrio(barrio, control.signal);
        if (control.signal.aborted || document.hidden) return;
        mostrar(resumen);
        informarBarrio('');
        if (!avisos) return;
        const { actuales, nueva } = alertasBarrio(resumen, leer(registro, []));
        try {
          if (!nueva || await avisar(resumen, nueva)) guardar(registro, actuales);
          else informarAvisos('Permite las notificaciones de AlertMe en los ajustes del celular.');
        } catch { informarAvisos('No pudimos mostrar el aviso. Consulta aquí la alerta de tu barrio.'); }
      } catch {
        if (!control.signal.aborted) informarBarrio('No pudimos actualizar la alerta. Revisa la conexión con la Alcaldía.');
      } finally { consultando = false; }
    }

    void consultar();
    const reloj = setInterval(consultar, 60_000);
    document.addEventListener('visibilitychange', consultar);
    return () => { control.abort(); clearInterval(reloj); document.removeEventListener('visibilitychange', consultar); };
  }, [origen, clave, barrio, avisos, intento]);

  async function activar() {
    if (avisos) { elegir({ barrio, avisos: false }); informarAvisos('Avisos desactivados.'); return; }
    try {
      const permitido = await habilitarAvisos();
      if (permitido) elegir({ barrio, avisos: true });
      informarAvisos(permitido ? 'Avisos activados.' : 'Permite las notificaciones de AlertMe en los ajustes del celular.');
    } catch { informarAvisos('No pudimos activar las notificaciones en este celular.'); }
  }

  return <>
    <section className="tarjeta">
      <h1>Consulta tu barrio</h1>
      <label htmlFor="barrio">Barrio</label>
      <select id="barrio" disabled={!barrios} value={barrio} onChange={(e) => { mostrar(null); informarBarrio(''); elegir({ barrio: e.target.value, avisos }); }}>
        <option value="">{barrios ? 'Selecciona tu barrio' : 'Cargando barrios…'}</option>
        {barrios?.map((item) => <option key={item.nombre} value={item.nombre}>{item.nombre}</option>)}
      </select>
      {barrio && <><button onClick={activar}>{avisos ? 'Desactivar avisos de lluvia' : 'Activar avisos de lluvia'}</button>
        <p className="nota">Los avisos se actualizan mientras AlertMe está abierto.</p></>}
      {estadoAvisos && <p role="status">{estadoAvisos}</p>}
      <button className="secundario" onClick={cambiar}>Cambiar servidor</button>
    </section>
    {(errorLista || errorBarrio) && <section className="tarjeta"><p role="alert">{errorLista || errorBarrio}</p>
      <button onClick={() => reintentar(intento + 1)}>Reintentar</button></section>}
    {barrio && !datos && !errorBarrio && <p role="status">Consultando el barrio…</p>}
    {datos && <Resumen datos={datos} />}
  </>;
}

function App() {
  const [origen, conectar] = useState(() => {
    try { return origenServidor(leer(PREF, ''), IP_LAN); } catch { return ''; }
  });
  const [cambiar, editar] = useState(!origen);
  return <main>
    <header><img src={icono} width="36" height="36" alt="" /><span>AlertMe</span></header>
    {cambiar ? <Conexion anterior={origen} conectar={(nuevo) => { guardar(PREF, nuevo); conectar(nuevo); editar(false); }} />
      : <Ciudadania key={origen} origen={origen} cambiar={() => editar(true)} />}
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
