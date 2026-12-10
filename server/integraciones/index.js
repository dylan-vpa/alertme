// Integraciones con APIs en tiempo real (Configuración → Integraciones). Cada una se puede activar o apagar
// sin tocar código; el interruptor queda en data/integraciones/config.json (fuera de git) y las llaves viven
// solo en .env. Con una integración apagada, la app usa los datos de muestra en la «fecha de la demo».
//
//   integracionActiva('open_meteo')  → ¿está encendida y tiene lo que necesita?
//   fechaDemo(datos)                 → 'AAAA-MM-DD HH:00' de los datos de muestra que se muestran como «hoy»
//
// Aquí nunca se devuelve el valor de una variable de entorno: solo su nombre y si está configurada.
import fs from 'node:fs';
import path from 'node:path';
import { ErrorHttp } from '../api/http.js';
import { horaPico } from '../api/alertas.js';

const RUTA = path.resolve(import.meta.dirname, '../../data/integraciones/config.json');

/** Catálogo. `requiere`: variables sin las cuales no puede activarse. `opcionales`: mejoran el servicio. */
export const INTEGRACIONES = [
  {
    id: 'calles_osm', tipo: 'direcciones', nombre: 'Índice local de calles', proveedor: 'OpenStreetMap (copia en este equipo)',
    que_hace: 'Ubica direcciones con nomenclatura (Calle 60 # 28-12) en el cruce de la vía, sin internet y sin enviar la dirección a nadie.',
    por_defecto: true, fija: true, requiere: [], opcionales: ['CALLES_ARCHIVO'],
    envia: 'Nada: la búsqueda ocurre en este equipo.', licencia: 'ODbL · © OpenStreetMap contributors', url: 'https://www.openstreetmap.org/copyright',
  },
  {
    id: 'nominatim', tipo: 'direcciones', nombre: 'Búsqueda de lugares en línea', proveedor: 'Nominatim (OpenStreetMap)',
    que_hace: 'Busca sitios y barrios por nombre (un colegio, un parque, un centro comercial) cuando el texto no es una dirección con nomenclatura.',
    por_defecto: true, requiere: [], opcionales: ['NOMINATIM_URL', 'NOMINATIM_LLAVE'],
    envia: 'El texto que la persona escribió, desde este servidor (nunca su teléfono ni su IP).', licencia: 'ODbL · política de uso de Nominatim (1 consulta por segundo)', url: 'https://operations.osmfoundation.org/policies/nominatim/',
  },
  {
    id: 'open_meteo', tipo: 'clima', nombre: 'Pronóstico de lluvia por zona', proveedor: 'Open-Meteo',
    que_hace: 'Lluvia de la hora actual y de las próximas 24 horas en el centro de cada zona de amenaza. Con ella se decide la alerta por lluvia.',
    por_defecto: true, requiere: [], opcionales: ['CLIMA_ARCHIVO'],
    envia: 'Solo las coordenadas del centro de cada zona de amenaza.', licencia: 'CC BY 4.0 · sin llave', url: 'https://open-meteo.com/',
  },
  {
    id: 'openweather', tipo: 'clima', nombre: 'Pronóstico de respaldo', proveedor: 'OpenWeather',
    que_hace: 'Segundo pronóstico de lluvia: se usa solo si Open-Meteo no responde. Es un promedio de 3 horas, así que suaviza los picos.',
    por_defecto: false, requiere: ['OPENWEATHER_API_KEY'], opcionales: [],
    envia: 'Solo las coordenadas del centro de cada zona de amenaza.', licencia: 'Plan gratuito de OpenWeather (llave propia)', url: 'https://openweathermap.org/forecast5',
    nota: 'Sin probar con una llave real: falta OPENWEATHER_API_KEY.',
  },
  {
    id: 'ideam', tipo: 'clima', nombre: 'Lluvia observada por estaciones', proveedor: 'IDEAM · datos.gov.co',
    que_hace: 'Mediciones de lluvia de las estaciones automáticas del IDEAM en el municipio (últimas 48 horas) y el estado de las estaciones.',
    por_defecto: true, requiere: [], opcionales: ['SOCRATA_APP_TOKEN'],
    envia: 'Solo el código DIVIPOLA del municipio.', licencia: 'CC BY-SA 4.0', url: 'https://www.datos.gov.co/d/57sv-p2fu',
  },
];

const porId = new Map(INTEGRACIONES.map((i) => [i.id, i]));
let cache = null;

function archivo() { return process.env.INTEGRACIONES_ARCHIVO || RUTA; }

function leer() {
  if (cache && cache.archivo === archivo()) return cache.valor;
  let valor = { activas: {}, fecha_demo: null };
  // En `node --test` no se lee la configuración real del equipo, salvo que la prueba fije su propio archivo.
  if (!process.env.NODE_TEST_CONTEXT || process.env.INTEGRACIONES_ARCHIVO) {
    try {
      const j = JSON.parse(fs.readFileSync(archivo(), 'utf8'));
      if (j && typeof j === 'object') valor = { activas: { ...(j.activas ?? {}) }, fecha_demo: typeof j.fecha_demo === 'string' ? j.fecha_demo : null };
    } catch { /* sin archivo: valores por defecto */ }
  }
  cache = { archivo: archivo(), valor };
  return valor;
}

function guardar(valor) {
  const f = archivo();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(valor, null, 2));
  fs.renameSync(tmp, f);
  cache = { archivo: f, valor };
}

const configurada = (n, env = process.env) => Boolean(env[n] && String(env[n]).trim());
const faltantes = (i, env = process.env) => i.requiere.filter((n) => !configurada(n, env));

/**
 * Valor inicial del interruptor. El clima en tiempo real arranca apagado: la demo se presenta con los datos de
 * muestra en una fecha exacta. Se enciende en Configuración o con CLIMA_TIEMPO_REAL=1 en .env. En `node --test`
 * arranca encendido para que las pruebas del pronóstico (con fetch simulado) sigan cubriendo ese camino.
 */
function porDefecto(i, env = process.env) {
  if (i.id !== 'open_meteo') return i.por_defecto;
  const v = String(env.CLIMA_TIEMPO_REAL ?? '').trim().toLowerCase();
  if (v) return ['1', 'true', 'si', 'sí'].includes(v);
  return Boolean(env.NODE_TEST_CONTEXT);
}

/** ¿Encendida? (interruptor de Configuración, o el valor por defecto). No mira si tiene llave. */
export function integracionEncendida(id) {
  const i = porId.get(id);
  if (!i) return false;
  if (i.fija) return true;
  const v = leer().activas[id];
  return typeof v === 'boolean' ? v : porDefecto(i);
}

/** ¿Se puede usar ahora? Encendida y con sus variables obligatorias. */
export function integracionActiva(id, env = process.env) {
  const i = porId.get(id);
  return !!i && integracionEncendida(id) && faltantes(i, env).length === 0;
}

export function cambiarIntegracion(id, activa) {
  const i = porId.get(id);
  if (!i) throw new ErrorHttp(404, 'No existe esa integración.');
  if (typeof activa !== 'boolean') throw new ErrorHttp(400, 'Indique activa: true o false.');
  if (i.fija) throw new ErrorHttp(400, `${i.nombre} funciona en este equipo y no se apaga.`);
  if (activa && faltantes(i).length) throw new ErrorHttp(409, `Falta configurar ${faltantes(i).join(', ')} en el archivo .env del servidor y reiniciar.`);
  const v = leer();
  guardar({ ...v, activas: { ...v.activas, [id]: activa } });
  return estadoIntegracion(i);
}

/** Horas disponibles en los datos de muestra (primera y última lectura de lluvia). */
export function rangoMuestra(datos) {
  let min = null, max = null;
  for (const r of datos.lluvia ?? []) {
    if (!min || r.fecha_hora < min) min = r.fecha_hora;
    if (!max || r.fecha_hora > max) max = r.fecha_hora;
  }
  return { desde: min, hasta: max };
}

const normalizar = (s) => {
  const m = String(s ?? '').trim().match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2})(?::\d{2})?/);
  return m ? `${m[1]} ${m[2]}:00` : null;
};

/**
 * Fecha exacta de la demo: la hora de los datos de muestra que la app presenta como «ahora» cuando el clima en
 * tiempo real está apagado. Orden: la guardada en Configuración, FECHA_DEMO del .env, o la hora de más lluvia.
 */
export function fechaDemo(datos, env = process.env) {
  const { desde, hasta } = rangoMuestra(datos);
  const valida = (f) => (f && desde && f >= desde && f <= hasta ? f : null);
  return valida(normalizar(leer().fecha_demo)) ?? valida(normalizar(env.FECHA_DEMO)) ?? horaPico(datos)?.fecha_hora ?? desde;
}

export function cambiarFechaDemo(datos, valor) {
  const f = normalizar(valor);
  const { desde, hasta } = rangoMuestra(datos);
  if (!f) throw new ErrorHttp(400, 'Escriba la fecha así: 2026-09-14 15:00.');
  if (!desde || f < desde || f > hasta) throw new ErrorHttp(400, `Los datos de muestra van del ${desde} al ${hasta}. Elija una hora dentro de ese rango.`);
  guardar({ ...leer(), fecha_demo: f });
  return f;
}

function estadoIntegracion(i, env = process.env) {
  const encendida = integracionEncendida(i.id);
  const falta = faltantes(i, env);
  return {
    id: i.id, tipo: i.tipo, nombre: i.nombre, proveedor: i.proveedor, que_hace: i.que_hace, envia: i.envia,
    licencia: i.licencia, url: i.url, fija: !!i.fija, ...(i.nota ? { nota: i.nota } : {}),
    encendida, activa: encendida && !falta.length,
    estado: !encendida ? 'apagada' : falta.length ? 'falta_llave' : 'activa',
    falta,
    variables: [...i.requiere, ...i.opcionales].map((nombre) => ({ nombre, configurada: configurada(nombre, env), obligatoria: i.requiere.includes(nombre) })),
  };
}

/** Estado para Configuración: nunca incluye valores de variables. */
export function estadoIntegraciones(datos) {
  const r = rangoMuestra(datos);
  const tiempoReal = integracionActiva('open_meteo') || integracionActiva('openweather');
  return {
    integraciones: INTEGRACIONES.map((i) => estadoIntegracion(i)),
    datos: {
      modo: tiempoReal ? 'tiempo_real' : 'muestra',
      fecha_demo: fechaDemo(datos), desde: r.desde, hasta: r.hasta, hora_pico: horaPico(datos)?.fecha_hora ?? null,
      nota: tiempoReal
        ? 'El clima viene de una API en tiempo real. La fecha de la demo solo se usa para «Ver el día de más lluvia» y si las APIs se apagan.'
        : 'Clima en tiempo real apagado: la app muestra los datos de muestra en la fecha de la demo, y lo dice en cada pantalla.',
    },
  };
}

/** Solo para pruebas: olvida lo leído del archivo. */
export function olvidarIntegraciones() { cache = null; }
