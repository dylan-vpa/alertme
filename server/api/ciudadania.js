// Lo que deja la landing ciudadana, para el equipo de Prevención (solo rol funcionario):
//
// GET  /api/ciudadania/inscripciones        → personas inscritas a alertas (teléfono enmascarado) y totales
// GET  /api/ciudadania/consultas?dias=30    → cuántas consultas hubo por día, tipo de búsqueda, resultado y zona
// GET  /api/integraciones                   → APIs en tiempo real, su estado y la fecha de la demo
// POST /api/integraciones/fecha-demo        → { fecha_hora: '2026-09-14 15:00' }
// POST /api/integraciones/:id               → { activa: true | false }
// POST /api/integraciones/:id/probar        → hace una consulta real y dice si respondió
//
// Ley 1581 de 2012: el teléfono sale siempre enmascarado; de la ubicación solo queda la cuadra (tres decimales)
// y la referencia que la persona escribió. De las consultas no se guarda ni la dirección ni el punto.
import { ErrorHttp, leerBody } from './http.js';
import { enmascararTelefono } from './privacidad.js';
import { bitacoraCompartida } from '../notificaciones/almacen.js';
import { estadoIntegraciones, cambiarIntegracion, cambiarFechaDemo, integracionActiva, INTEGRACIONES } from '../integraciones/index.js';
import { indiceCalles } from '../geo/calles.js';
import { buscarLugares } from '../geo/nominatim.js';
import { climaZonas, zonasClima } from '../clima/openmeteo.js';
import { llaveOpenWeather, consultarOpenWeather } from '../clima/openweather.js';
import { resumenDatosAbiertos } from '../datos_abiertos/index.js';

const soloPrevencion = (ctx) => {
  if (ctx.rol !== 'funcionario') throw new ErrorHttp(403, 'Solo el equipo de Prevención ve las inscripciones, las consultas y las integraciones.');
};

const EXPOSICION = { dentro_alta: 'Dentro de amenaza alta', dentro_media: 'Dentro de amenaza media', cerca: 'Cerca de una zona', fuera: 'Fuera de las zonas', ficha: 'Ficha de barrio o zona', sin_ubicar: 'No se pudo ubicar' };
const ORIGEN = { direccion: 'Dirección', lugar: 'Lugar por nombre', mapa: 'Punto en el mapa', gps: 'Mi ubicación', barrio: 'Barrio', zona: 'Zona del mapa' };

const sumar = (filas, clave, etiquetas = {}) => {
  const m = new Map();
  for (const f of filas) { const k = clave(f); if (k != null && k !== '') m.set(k, (m.get(k) || 0) + (f.n ?? 1)); }
  return [...m.entries()].map(([id, total]) => ({ id, nombre: etiquetas[id] ?? id, total })).sort((a, b) => b.total - a.total);
};

export function resumenInscripciones(datos, almacen) {
  const nombreZona = new Map(datos.plan.map((z) => [z.id_zona, z.nombre_zona]));
  const filas = almacen.inscripciones().map((f) => ({
    telefono: enmascararTelefono(String(f.telefono ?? '').replace(/^\+?57(?=3\d{9}$)/, '')), barrio: f.barrio, canal: f.canal, creado: f.creado,
    id_zona: f.id_zona ?? null, nombre_zona: f.id_zona ? nombreZona.get(f.id_zona) ?? f.id_zona : null,
    exposicion: f.exposicion ?? null, exposicion_texto: f.exposicion ? EXPOSICION[f.exposicion] ?? f.exposicion : 'Inscrito por barrio',
    referencia: f.referencia ?? null, lon: f.lon ?? null, lat: f.lat ?? null,
  }));
  return {
    total: filas.length,
    en_zona: filas.filter((f) => f.exposicion === 'dentro_alta' || f.exposicion === 'dentro_media').length,
    con_ubicacion: filas.filter((f) => f.lon != null).length,
    por_canal: sumar(filas, (f) => f.canal, { whatsapp: 'WhatsApp', sms: 'SMS', llamada: 'Llamada' }),
    por_barrio: sumar(filas, (f) => f.barrio),
    por_exposicion: sumar(filas, (f) => f.exposicion ?? 'por_barrio', { ...EXPOSICION, por_barrio: 'Inscrito por barrio' }),
    por_zona: sumar(filas, (f) => f.id_zona, Object.fromEntries(nombreZona)),
    inscripciones: filas,
    nota: 'Teléfonos enmascarados. La ubicación es la cuadra (unos 100 m), no la vivienda. Datos tratados con consentimiento (Ley 1581 de 2012).',
  };
}

export function resumenConsultas(datos, almacen, dias = 30, ahora = Date.now()) {
  const n = Math.min(Math.max(Number(dias) || 30, 1), 365);
  const dia = (t) => new Date(t - 5 * 3600_000).toISOString().slice(0, 10);
  const filas = almacen.consultas(dia(ahora - (n - 1) * 86400_000));
  const nombreZona = Object.fromEntries(datos.plan.map((z) => [z.id_zona, z.nombre_zona]));
  const porDia = new Map();
  for (let i = n - 1; i >= 0; i--) porDia.set(dia(ahora - i * 86400_000), 0);
  for (const f of filas) if (porDia.has(f.dia)) porDia.set(f.dia, porDia.get(f.dia) + f.n);
  const total = filas.reduce((s, f) => s + f.n, 0);
  const enZona = filas.filter((f) => f.exposicion === 'dentro_alta' || f.exposicion === 'dentro_media').reduce((s, f) => s + f.n, 0);
  return {
    dias: n, total, hoy: porDia.get(dia(ahora)) ?? 0, en_zona: enZona,
    sin_ubicar: filas.filter((f) => f.exposicion === 'sin_ubicar').reduce((s, f) => s + f.n, 0),
    por_dia: [...porDia.entries()].map(([d, t]) => ({ dia: d, total: t })),
    por_origen: sumar(filas, (f) => f.origen, ORIGEN),
    por_exposicion: sumar(filas, (f) => f.exposicion, EXPOSICION),
    por_zona: sumar(filas, (f) => f.id_zona, nombreZona),
    nota: 'Conteos anónimos: de cada consulta solo queda el día, cómo se buscó, el resultado y la zona. No se guarda la dirección, el punto ni quién consultó.',
  };
}

/** Hace una consulta real a la integración y dice si respondió. Nunca devuelve llaves. */
async function probar(datos, id) {
  const t0 = Date.now();
  const ok = (detalle) => ({ id, ok: true, ms: Date.now() - t0, detalle });
  try {
    if (id === 'calles_osm') {
      const idx = await indiceCalles();
      if (!idx) throw new Error('Falta el índice de calles. Genérelo con: node scripts/calles-osm.mjs');
      return ok(`${idx.vias} vías de OpenStreetMap en este equipo (datos del ${String(idx.fecha_osm ?? idx.generado ?? '').slice(0, 10)}).`);
    }
    if (!integracionActiva(id)) throw new Error('La integración está apagada o le falta una variable en .env.');
    if (id === 'nominatim') {
      const l = await buscarLugares('Estadio Metropolitano', { caja: datos.calidad?.caja_municipio ?? null, municipio: datos.territorio?.municipio ?? '' });
      return ok(l.length ? `Respondió: ${l[0].etiqueta}.` : 'Respondió, pero sin resultados para la búsqueda de prueba.');
    }
    if (id === 'open_meteo') {
      const c = await climaZonas(datos);
      if (c.fuente !== 'open-meteo' || c.desactualizado) throw new Error('Open-Meteo no respondió; se está usando el respaldo.');
      return ok(`Pronóstico recibido para ${c.zonas.length} zonas.`);
    }
    if (id === 'openweather') {
      if (!llaveOpenWeather()) throw new Error('Falta OPENWEATHER_API_KEY en .env.');
      const zonas = zonasClima(datos).slice(0, 1);
      const r = await consultarOpenWeather(zonas);
      return ok(`Pronóstico recibido (${r.length} zona de prueba).`);
    }
    if (id === 'ideam') {
      const r = await resumenDatosAbiertos(datos);
      const f = r.fuentes.filter((x) => x.id.startsWith('ideam'));
      if (!f.length || f.every((x) => x.estado === 'sin_respuesta')) throw new Error('datos.gov.co no respondió.');
      return ok(f.map((x) => `${x.nombre}: ${x.estado === 'en_uso' ? 'con datos' : 'sin datos del municipio'}`).join(' · '));
    }
    throw new ErrorHttp(404, 'No existe esa integración.');
  } catch (e) {
    if (e instanceof ErrorHttp) throw e;
    return { id, ok: false, ms: Date.now() - t0, detalle: String(e?.message ?? e).slice(0, 200) };
  }
}

export function rutasCiudadania(r, datos, opciones = {}) {
  const almacen = () => opciones.almacen ?? bitacoraCompartida();
  r.get('/api/ciudadania/inscripciones', (ctx) => { soloPrevencion(ctx); return resumenInscripciones(datos, almacen()); });
  r.get('/api/ciudadania/consultas', (ctx) => { soloPrevencion(ctx); return resumenConsultas(datos, almacen(), ctx.url.searchParams.get('dias')); });
  r.get('/api/integraciones', (ctx) => { soloPrevencion(ctx); return estadoIntegraciones(datos); });
  r.post('/api/integraciones/fecha-demo', async (ctx) => {
    soloPrevencion(ctx);
    const body = await leerBody(ctx.req, 1024);
    cambiarFechaDemo(datos, body?.fecha_hora);
    return estadoIntegraciones(datos);
  });
  r.post('/api/integraciones/:id/probar', async (ctx) => {
    soloPrevencion(ctx);
    if (!INTEGRACIONES.some((i) => i.id === ctx.params.id)) throw new ErrorHttp(404, 'No existe esa integración.');
    return probar(datos, ctx.params.id);
  });
  r.post('/api/integraciones/:id', async (ctx) => {
    soloPrevencion(ctx);
    const body = await leerBody(ctx.req, 1024);
    cambiarIntegracion(ctx.params.id, body?.activa);
    return estadoIntegraciones(datos);
  });
}
