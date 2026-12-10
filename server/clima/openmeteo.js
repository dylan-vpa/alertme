// Pronóstico por centroide de zona. La petición solo contiene coordenadas de polígonos de amenaza.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { umbralesLluvia, zonaProps, zonasCubiertas } from '../api/alertas.js';
import { integracionActiva, fechaDemo } from '../integraciones/index.js';
import { consultarOpenWeather } from './openweather.js';
import { ErrorHttp } from '../api/http.js';
import { umbralesVigentes } from '../agente/flujos.js';

const HOSTS = new Set(['api.open-meteo.com']);
const URL_PRONOSTICO = 'https://api.open-meteo.com/v1/forecast';
const ZONA_HORARIA = 'America/Bogota';
const HORA = 60 * 60 * 1000;
const CACHE_MS = 15 * 60 * 1000;
const NUMERO = new Intl.NumberFormat('es-CO');
const CAMPOS = {
  precipitation: 'lluvia_mm_h',
  precipitation_probability: 'probabilidad_pct',
  temperature_2m: 'temperatura_c',
  wind_speed_10m: 'viento_km_h',
  weather_code: 'codigo_tiempo',
};
const cache = new WeakMap();
const archivoClima = () => process.env.CLIMA_ARCHIVO || path.resolve(import.meta.dirname, '../../data/clima/ultima.json');
/** Nombre visible de cada fuente de clima. */
export const ETIQUETA_FUENTE = { 'open-meteo': 'Open-Meteo', openweather: 'OpenWeather', muestra: 'Datos de muestra' };
export const etiquetaFuente = (f) => ETIQUETA_FUENTE[f] ?? f ?? 'Sin fuente';
export const sinClima =() => new ErrorHttp(503, 'Sin conexión al servicio de clima', { codigo: 'CLIMA_SIN_DATOS' });
const horaIso = (ms) => new Date(ms).toISOString().slice(0, 16);
const horaBogota = (ms) => horaIso(Math.floor(ms / HORA) * HORA - 5 * HORA);

// El área se calcula respecto de un origen cercano para evitar cancelación numérica.
function centroide(poligonos) {
  const origen = poligonos[0]?.[0]?.[0];
  if (!origen) return null;
  let peso = 0, x = 0, y = 0;
  for (const poligono of poligonos) {
    for (const [i, anillo] of poligono.entries()) {
      let area = 0, cx = 0, cy = 0;
      for (let j = 0; j < anillo.length; j++) {
        const a = anillo[j], b = anillo[(j + 1) % anillo.length];
        const ax = a[0] - origen[0], ay = a[1] - origen[1];
        const bx = b[0] - origen[0], by = b[1] - origen[1];
        const cruz = ax * by - bx * ay;
        area += cruz;
        cx += (ax + bx) * cruz;
        cy += (ay + by) * cruz;
      }
      const signo = Math.sign(area) * (i === 0 ? 1 : -1);
      peso += area * signo;
      x += cx * signo;
      y += cy * signo;
    }
  }
  if (!(peso > 0)) return null;
  const lon = origen[0] + x / (3 * peso), lat = origen[1] + y / (3 * peso);
  return Math.abs(lon) <= 180 && Math.abs(lat) <= 90 ? [+lon.toFixed(6), +lat.toFixed(6)] : null;
}

function zonasDe(datos) {
  const props = zonaProps(datos);
  const umbrales = umbralesLluvia(datos, props);
  const plan = new Map(datos.plan.map((z) => [z.id_zona, z]));
  const porZona = new Map();
  for (const { properties: p, geometry: g } of datos.zonas.features) {
    if (p?.elemento !== 'zona' || !p.id_zona || !['Polygon', 'MultiPolygon'].includes(g?.type)) continue;
    if (!porZona.has(p.id_zona)) porZona.set(p.id_zona, []);
    porZona.get(p.id_zona).push({ nivel: p.nivel_amenaza, poligonos: g.type === 'Polygon' ? [g.coordinates] : g.coordinates });
  }
  return [...porZona].map(([id, figuras]) => {
    // La zona media contiene la alta en el territorio. Se usa el contorno amplio cuando existe.
    const medias = figuras.filter((f) => f.nivel === 'media');
    const p = props.get(id), z = plan.get(id);
    return {
      id_zona: id, nombre_zona: z?.nombre_zona ?? p.nombre_zona ?? id,
      tipo_amenaza: z?.tipo_amenaza ?? p.tipo_amenaza,
      barrios: [...new Set([...(z?.barrios ?? []), ...String(p.barrios ?? '').split(',').map((b) => b.trim()).filter(Boolean)])],
      umbral_mm_h: umbrales.get(id),
      centroide: centroide((medias.length ? medias : figuras).flatMap((f) => f.poligonos)),
    };
  });
}

async function consultarLote(zonas) {
  if (zonas.some((z) => !z.centroide)) throw new Error('Falta el centroide de una zona');
  const url = new URL(URL_PRONOSTICO);
  if (url.protocol !== 'https:' || !HOSTS.has(url.host) || url.username || url.password) throw new Error('Destino de clima no permitido');
  url.search = new URLSearchParams({
    latitude: zonas.map((z) => z.centroide[1]).join(','),
    longitude: zonas.map((z) => z.centroide[0]).join(','),
    hourly: Object.keys(CAMPOS).join(','),
    timezone: ZONA_HORARIA,
    forecast_hours: '48',
  });
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'error' });
  if (!res.ok) throw new Error('Open-Meteo no respondió correctamente');
  const json = await res.json();
  const lote = Array.isArray(json) ? json : [json];
  if (lote.length !== zonas.length) throw new Error('Lote de clima incompleto');
  return lote.map(({ hourly: h }) => {
    if (!Array.isArray(h?.time) || h.time.length !== 48 || Object.keys(CAMPOS).some((k) => !Array.isArray(h[k]) || h[k].length !== h.time.length))
      throw new Error('Serie de clima incompleta');
    const inicio = Date.parse(h.time[0] + 'Z');
    const actual = horaBogota(Date.now());
    if (!h.time.includes(actual) || h.time.indexOf(actual) + 24 >= h.time.length)
      throw new Error('Serie de clima fuera del periodo solicitado');
    return h.time.map((hora, i) => {
      const lluvia = h.precipitation[i], probabilidad = h.precipitation_probability[i];
      if (hora !== horaIso(inicio + i * HORA) || !Number.isFinite(lluvia) || lluvia < 0 ||
        !Number.isFinite(probabilidad) || probabilidad < 0 || probabilidad > 100) throw new Error('Serie de clima inválida');
      return { hora, ...Object.fromEntries(Object.entries(CAMPOS).map(([k, campo]) => [campo, Number.isFinite(h[k][i]) ? h[k][i] : null])) };
    });
  });
}

const maximo = (serie, campo) => {
  const valores = serie.map((h) => h[campo]).filter(Number.isFinite);
  return valores.length ? Math.max(...valores) : null;
};

export function resumirClima({ centroide: punto, ...zona }, serie, fuente, actualizado_en, ahora, desactualizado = false) {
  const referencia = desactualizado ? Date.parse(actualizado_en) : ahora;
  const indice = serie.findLastIndex((h) => h.hora <= horaBogota(referencia));
  const actual = serie[indice] ?? null;
  const horas = serie.slice(indice + 1, indice + 25);
  const max_6h_mm_h = maximo(horas.slice(0, 6), 'lluvia_mm_h');
  const max_24h_mm_h = maximo(horas, 'lluvia_mm_h');
  const probabilidad_max_pct = maximo(horas, 'probabilidad_pct');
  const hora_pico = max_24h_mm_h > 0 ? horas.find((h) => h.lluvia_mm_h === max_24h_mm_h).hora : null;
  const umbral = zona.umbral_mm_h;
  const lluviaEvaluada = maximo([actual, ...horas].filter(Boolean), 'lluvia_mm_h');
  const proporcion = umbral > 0 && lluviaEvaluada !== null ? lluviaEvaluada / umbral : null;
  const alcanzaUmbral = proporcion >= 1;
  const requiereVigilancia = proporcion >= 0.7 || probabilidad_max_pct >= 60;
  const estado = alcanzaUmbral ? 'alerta' : requiereVigilancia ? 'vigilancia' : 'normal';
  const pct_umbral = proporcion === null ? null : Math.round(100 * proporcion);
  const ventana = desactualizado ? 'En las 24 horas del pronóstico guardado' : 'En las próximas 24 horas';
  const lluvia = max_24h_mm_h === null ? 'no hay datos de lluvia' : `el máximo por hora es de ${NUMERO.format(max_24h_mm_h)} mm/h`;
  const comparacion = umbral > 0 && max_24h_mm_h !== null ? ` (${Math.round(100 * max_24h_mm_h / umbral)} % del umbral de ${NUMERO.format(umbral)} mm/h)` : '';
  const probabilidad = probabilidad_max_pct === null ? '' : ` La probabilidad máxima de lluvia es del ${probabilidad_max_pct} %.`;
  const pico = hora_pico ? ` El pico es el ${hora_pico.slice(8, 10)}/${hora_pico.slice(5, 7)} a las ${hora_pico.slice(11)} (hora de Colombia).` : '';
  const texto = `${ventana}, ${lluvia}${comparacion}.${pico}${probabilidad}`;
  return { ...zona, centroide: punto, fuente, actualizado_en, desactualizado, estado, texto, actual,
    max_6h_mm_h, max_24h_mm_h, probabilidad_max_pct, hora_pico, pct_umbral, horas };
}

export function estadoClima(datos) {
  const lote = cache.get(datos)?.lote;
  return {
    fuente: lote?.fuente ?? null,
    actualizado_en: lote?.actualizado_en ?? null,
    desactualizado: lote?.desactualizado ?? null,
  };
}

/**
 * Clima con los datos de muestra en la fecha exacta de la demo (Configuración → Integraciones): se usa cuando
 * las APIs de clima en tiempo real están apagadas. La lluvia de cada zona es la mayor de las estaciones del
 * sample que la cubren, hora por hora, desde la fecha de la demo. Siempre va marcado como `fuente: 'muestra'`.
 */
/** Zonas con su centro, para probar una integración de clima. */
export const zonasClima = (datos) => cache.get(datos)?.zonas ?? zonasDe(datos);

export async function climaMuestra(datos, fecha = fechaDemo(datos)) {
  const zonas = cache.get(datos)?.zonas ?? zonasDe(datos);
  const inicio = Date.parse(`${fecha.replace(' ', 'T')}:00Z`); // hora local del sample, tratada como reloj de pared
  const porHora = new Map();
  for (const r of datos.lluvia) {
    if (!porHora.has(r.fecha_hora)) porHora.set(r.fecha_hora, new Map());
    porHora.get(r.fecha_hora).set(r.id_estacion, Number(r.lluvia_mm));
  }
  const estaciones = new Map(zonas.map((z) => [z.id_zona, datos.estaciones.filter((e) => zonasCubiertas(e).includes(z.id_zona)).map((e) => e.id_estacion)]));
  const umbrales = await umbralesAgente(datos);
  const ahora = inicio + 5 * HORA; // el mismo instante en UTC
  const actualizado_en = new Date(ahora).toISOString();
  return {
    fuente: 'muestra', actualizado_en, desactualizado: false, zona_horaria: ZONA_HORARIA, fecha_demo: fecha,
    zonas: zonas.map((z) => {
      const serie = Array.from({ length: 48 }, (_, i) => {
        const hora = horaIso(inicio + i * HORA);
        const lecturas = porHora.get(hora.replace('T', ' '));
        const valores = (estaciones.get(z.id_zona) ?? []).map((id) => lecturas?.get(id)).filter(Number.isFinite);
        return { hora, lluvia_mm_h: valores.length ? Math.max(...valores) : null, probabilidad_pct: null, temperatura_c: null, viento_km_h: null, codigo_tiempo: null };
      });
      return resumirClima(umbrales.has(z.id_zona) ? { ...z, umbral_mm_h: umbrales.get(z.id_zona) } : z, serie, 'muestra', actualizado_en, ahora);
    }),
  };
}

export async function climaZonas(datos) {
  const conOpenMeteo = integracionActiva('open_meteo'), conOpenWeather = integracionActiva('openweather');
  if (!conOpenMeteo && !conOpenWeather) return climaMuestra(datos);
  let entrada = cache.get(datos);
  if (!entrada || (!entrada.pendiente && Date.now() >= entrada.vence)) {
    const zonas = entrada?.zonas ?? zonasDe(datos);
    entrada = { zonas };
    cache.set(datos, entrada);
    const vigente = entrada;
    vigente.pendiente = (async () => {
      const archivo = archivoClima();
      const huella = JSON.stringify(zonas.map(({ id_zona, centroide }) => [id_zona, centroide]));
      let lote;
      try {
        if (!zonas.length) throw sinClima();
        if (!conOpenMeteo) throw new Error('Open-Meteo apagado');
        const series = await consultarLote(zonas);
        lote = { fuente: 'open-meteo', actualizado_en: new Date(Date.now()).toISOString(), huella, series };
      } catch {
        // Respaldo en tiempo real: OpenWeather, si está activo y tiene llave.
        if (conOpenWeather && zonas.length) {
          try {
            lote = { fuente: 'openweather', actualizado_en: new Date(Date.now()).toISOString(), huella, series: await consultarOpenWeather(zonas) };
          } catch (e) { console.warn('[clima] OpenWeather no respondió:', e?.message ?? e); }
        }
        if (!lote) try {
          const respaldo = JSON.parse(await fs.readFile(archivo, 'utf8'));
          if (respaldo.fuente === 'open-meteo' && respaldo.huella === huella &&
            Number.isFinite(Date.parse(respaldo.actualizado_en)) && respaldo.series?.length === zonas.length &&
            respaldo.series.every((s) => Array.isArray(s) && s.length === 48 && s.every((h) =>
              typeof h?.hora === 'string' && Number.isFinite(h.lluvia_mm_h)))) {
            lote = { ...respaldo, desactualizado: true };
          }
        } catch { /* No hay una descarga anterior utilizable. */ }
      }
      if (lote && !lote.desactualizado && lote.fuente === 'open-meteo') {
        const temporal = `${archivo}.${randomUUID()}.tmp`;
        try {
          await fs.mkdir(path.dirname(archivo), { recursive: true });
          await fs.writeFile(temporal, JSON.stringify(lote), { mode: 0o600 });
          await fs.rename(temporal, archivo);
        } catch {
          await fs.unlink(temporal).catch(() => {});
          console.warn('[clima] No se pudo guardar la última respuesta de Open-Meteo');
        }
      }
      vigente.vence = Date.now() + (lote && !lote.desactualizado ? CACHE_MS : 60_000);
      vigente.lote = lote;
      return lote;
    })().finally(() => { vigente.pendiente = null; });
  }
  const lote = entrada.lote ?? await entrada.pendiente;
  if (!lote) throw sinClima();
  const { fuente, actualizado_en, series, desactualizado = false } = lote;
  const ahora = Date.now();
  const umbrales = await umbralesAgente(datos);
  return { fuente, actualizado_en, desactualizado, zona_horaria: ZONA_HORARIA,
    zonas: entrada.zonas.map((z, i) => resumirClima(umbrales.has(z.id_zona) ? { ...z, umbral_mm_h: umbrales.get(z.id_zona) } : z,
      series[i], fuente, actualizado_en, ahora, desactualizado)) };
}

/**
 * Umbral vigente por zona: el del flujo «Alerta por lluvia» del agente (Configuración → Agente), que parte del plan
 * y admite ajustes por zona o un umbral global. Si el flujo no se puede leer, queda el umbral del plan.
 */
export async function umbralesAgente(datos) {
  try {
    const u = await umbralesVigentes('alerta-lluvia', datos);
    if (u?.por_zona) return new Map(Object.entries(u.por_zona).map(([id, v]) => [id, v == null ? null : Number(v)]));
  } catch (e) {
    console.warn('[clima] No se pudieron leer los umbrales del agente; se usa el plan.', e?.message ?? e);
  }
  return new Map();
}

export const climaPublico = ({ centroide, ...zona }) => zona;

/**
 * Alerta por lluvia con la lluvia real de Open-Meteo: la hora actual y las 24 h siguientes.
 * Mismo contrato que `alertasLluvia` (una fila por zona) más `fuente`, `actualizado_en`, `desactualizado` y `pronostico`.
 * `en_alerta` es verdadero si la lluvia de la hora actual o la pronosticada alcanza el umbral de la zona.
 * Sin ningún dato real lanza `CLIMA_SIN_DATOS`.
 */
export async function alertasLluviaReal(datos) {
  const clima = await climaZonas(datos);
  return clima.zonas.map((z) => {
    const mm = z.actual?.lluvia_mm_h ?? null;
    const umbral = z.umbral_mm_h ?? null;
    return {
      id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza ?? null,
      estacion: clima.fuente, nombre_estacion: clima.fuente === 'muestra' ? 'Estaciones de los datos de muestra' : `${etiquetaFuente(clima.fuente)} (centro de la zona)`,
      fecha_hora: z.actual ? z.actual.hora.replace('T', ' ') : null,
      lluvia_mm_h: mm, umbral,
      en_alerta: z.estado === 'alerta',
      pct_umbral: umbral && mm !== null ? Math.round((100 * mm) / umbral) : null,
      fuente: clima.fuente, etiqueta_fuente: etiquetaFuente(clima.fuente),
      actualizado_en: clima.actualizado_en, desactualizado: clima.desactualizado,
      ...(clima.fecha_demo ? { fecha_demo: clima.fecha_demo } : {}),
      pronostico: climaPublico(z),
    };
  }).sort((a, b) => Number(b.en_alerta) - Number(a.en_alerta) || (b.pronostico.pct_umbral ?? -1) - (a.pronostico.pct_umbral ?? -1));
}
