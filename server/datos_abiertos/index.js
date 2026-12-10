// Datos abiertos de datos.gov.co para el contexto del municipio activo (DIVIPOLA del territorio).
// Solo agregados: el portal hace el conteo y aquí se guarda el resultado, nunca filas de personas ni de predios.
// Estados: en_uso (hay dato real), sin_datos (el portal respondió, pero no hay registros del municipio),
// sin_respuesta (el portal no respondió y no hay copia guardada) y requiere_convenio.
import { ErrorHttp } from '../api/http.js';
import { crearClienteSoda, HOST_SODA } from './socrata.js';
import { ideamEstaciones, ideamLluvia } from './fuentes/ideam.js';
import { integracionActiva } from '../integraciones/index.js';
import { ungrd } from './fuentes/ungrd.js';
import { sisbenGrupos } from './fuentes/dnp.js';
import { viviendasDane } from './fuentes/dane.js';
import { poblacionEscolar } from './fuentes/men.js';

export const FUENTES = [sisbenGrupos, viviendasDane, poblacionEscolar, ungrd, ideamLluvia, ideamEstaciones];
/** Las fuentes del IDEAM se consultan solo con la integración «ideam» activa (Configuración → Integraciones). */
const fuentesActivas = () => FUENTES.filter((f) => !f.id.startsWith('ideam') || integracionActiva('ideam'));

export const CONVENIO = [
  { id: 'sisben_nominal', nombre: 'Sisbén IV nominal (hogar por hogar)', entidad: 'DNP y Alcaldía',
    alimenta: 'Vulnerabilidad social de cada hogar',
    nota: 'Datos personales (Ley 1581 de 2012). Requiere convenio con el DNP y la Alcaldía; en datos.gov.co solo está la muestra anonimizada.' },
  { id: 'catastro_predio', nombre: 'Catastro por predio', entidad: 'Gestor catastral del municipio',
    alimenta: 'Material, avalúo y uso de cada predio',
    nota: 'Barranquilla es gestor catastral propio y no publica en datos.gov.co la base predial ni estadísticas catastrales del municipio (verificado el 9 de diciembre de 2026). Requiere convenio.' },
];

let consultar = crearClienteSoda();
const ultimo = new Map();

/** Solo para pruebas: cambia el cliente SODA (p. ej. con fetch simulado) y olvida los estados. */
export function fijarClienteSoda(cliente) { consultar = cliente; ultimo.clear(); }

function ficha(f, r, error) {
  const estado = error || r?.origen == null ? 'sin_respuesta' : r.datos == null ? 'sin_datos' : 'en_uso';
  return {
    id: f.id, nombre: f.nombre, entidad: f.entidad, dataset: f.dataset, licencia: f.licencia, alimenta: f.alimenta,
    ...(f.nota && { nota: f.nota }),
    url: `https://${HOST_SODA}/d/${f.dataset}`,
    estado,
    consultado_en: r?.consultado_en ?? null, actualizado_en: r?.actualizado_en ?? null,
    origen: r?.origen ?? null, desactualizado: r?.origen === 'cache_vencida',
    datos: estado === 'en_uso' ? r.datos : null,
  };
}

async function cargarFuente(f, divipola) {
  let resultado;
  try { resultado = ficha(f, await f.cargar(consultar, divipola)); }
  catch { resultado = ficha(f, null, true); }
  ultimo.set(f.id, resultado);
  return resultado;
}

const divipolaDe = (datos) => {
  const d = String(datos.territorio?.divipola ?? '');
  if (!/^\d{5}$/.test(d)) throw new ErrorHttp(503, 'Falta configurar el DIVIPOLA del territorio (territorios/<id>.json).', { codigo: 'DATOS_ABIERTOS_SIN_TERRITORIO' });
  return d;
};

const convenio = () => CONVENIO.map((c) => ({ ...c, estado: 'requiere_convenio' }));

export async function resumenDatosAbiertos(datos) {
  const divipola = divipolaDe(datos);
  return {
    divipola, municipio: datos.territorio?.municipio ?? null, portal: `https://${HOST_SODA}`,
    fuentes: await Promise.all(fuentesActivas().map((f) => cargarFuente(f, divipola))),
    convenio: convenio(),
  };
}

export async function fuenteDatosAbiertos(datos, id) {
  const divipola = divipolaDe(datos);
  const f = fuentesActivas().find((x) => x.id === id);
  if (f) return cargarFuente(f, divipola);
  const c = convenio().find((x) => x.id === id);
  if (c) return c;
  throw new ErrorHttp(404, 'No existe esa fuente de datos abiertos.');
}

/** Estado sin consultar la red (para Configuración → Servicios): lo último que se supo de cada fuente. */
export function estadoDatosAbiertos() {
  return [
    ...fuentesActivas().map((f) => {
      const u = ultimo.get(f.id);
      return u ? (({ datos, ...resto }) => resto)(u)
        : { id: f.id, nombre: f.nombre, entidad: f.entidad, dataset: f.dataset, licencia: f.licencia, alimenta: f.alimenta,
          url: `https://${HOST_SODA}/d/${f.dataset}`, estado: 'consultando', consultado_en: null, actualizado_en: null };
    }),
    ...convenio(),
  ];
}

/** Primera consulta en segundo plano al arrancar el servidor (no bloquea; con caché de un día). */
export function iniciarDatosAbiertos(datos) {
  if (process.env.DATOS_ABIERTOS === 'off') return;
  resumenDatosAbiertos(datos).catch(() => {});
}

const fechaCorta = (iso) => iso ? new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Bogota' }) : 'sin fecha publicada';
const miles = (n) => Number(n).toLocaleString('es-CO');

/** Texto del contexto municipal: cada cifra con su fuente y la fecha de actualización del conjunto. */
export function explicarDatosAbiertos(r) {
  const lineas = [`Contexto de ${r.municipio ?? `el municipio ${r.divipola}`} con datos abiertos de datos.gov.co:`];
  for (const f of r.fuentes) {
    const cita = `(${f.entidad}, conjunto ${f.dataset}, actualizado el ${fechaCorta(f.actualizado_en)}${f.desactualizado ? '; copia guardada, el portal no respondió' : ''})`;
    const d = f.datos;
    if (f.estado === 'sin_respuesta') { lineas.push(`• ${f.nombre}: el portal no respondió y no hay copia guardada.`); continue; }
    if (f.estado === 'sin_datos') { lineas.push(`• ${f.nombre}: el portal no tiene registros de este municipio.`); continue; }
    if (f.id === 'dnp_sisben_grupos')
      lineas.push(`• Sisbén IV (muestra anonimizada, corte ${d.corte}): ${d.por_grupo.map((g) => `grupo ${g.grupo} ${String(g.pct).replace('.', ',')} %`).join(', ')}; unas ${miles(d.personas)} personas estimadas ${cita}.`);
    else if (f.id === 'dane_viviendas')
      lineas.push(`• Viviendas estimadas en ${d.anio}: ${miles(d.viviendas)}; en ${d.anio_final}, ${miles(d.viviendas_anio_final)} ${cita}.`);
    else if (f.id === 'men_poblacion_escolar')
      lineas.push(`• Población de 5 a 16 años en ${d.anio}: ${miles(d.poblacion_5_16)} ${cita}.`);
    else if (f.id === 'ungrd_emergencias')
      lineas.push(`• Emergencias registradas por la UNGRD en ${d.desde.slice(0, 4)}: ${d.eventos}${d.por_evento.length ? ` (${d.por_evento.map((e) => `${e.tipo.toLowerCase()}: ${e.cantidad}`).join(', ')})` : ''} ${cita}.`);
    else if (f.id === 'ideam_precipitacion')
      lineas.push(`• Lluvia medida por el IDEAM en las últimas 48 horas: máximo ${String(d.maximo_mm).replace('.', ',')} mm en 10 minutos, en ${d.estaciones} estaciones; última lectura ${d.ultima_observacion.replace('T', ' ').slice(0, 16)} ${cita}.`);
    else if (f.id === 'ideam_estaciones')
      lineas.push(`• Estaciones del IDEAM en el municipio: ${d.estaciones}, de las cuales ${d.activas} activas ${cita}.`);
  }
  lineas.push(`Requieren convenio: ${r.convenio.map((c) => c.nombre.toLowerCase()).join(' y ')}.`);
  return lineas.join('\n');
}

/**
 * Una línea corta con los agregados del municipio que ya se conocen (sin consultar la red), para el prompt de un plan.
 * Vacía si todavía no hay datos. Solo agregados de datos.gov.co: nunca filas de personas.
 */
export function lineaMunicipal(max = 260) {
  const d = (id) => { const u = ultimo.get(id); return u?.estado === 'en_uso' ? u.datos : null; };
  const partes = [];
  const u = d('ungrd_emergencias');
  if (u) partes.push(`la UNGRD registra ${u.eventos} emergencias desde ${String(u.desde).slice(0, 4)}${u.por_evento?.length ? ` (${u.por_evento.slice(0, 3).map((e) => `${String(e.tipo).toLowerCase()} ${e.cantidad}`).join(', ')})` : ''}`);
  const v = d('dane_viviendas');
  if (v) partes.push(`el DANE estima ${miles(v.viviendas)} viviendas en ${v.anio}`);
  const s = d('dnp_sisben_grupos');
  const a = s?.por_grupo?.find((g) => g.grupo === 'A');
  if (a) partes.push(`el ${String(a.pct).replace('.', ',')} % del Sisbén IV está en el grupo A (pobreza extrema)`);
  const i = d('ideam_precipitacion');
  if (i) partes.push(`el IDEAM midió hasta ${String(i.maximo_mm).replace('.', ',')} mm en 10 minutos en las últimas 48 horas`);
  if (!partes.length) return '';
  const linea = `Contexto del municipio (datos.gov.co): ${partes.join('; ')}.`;
  return linea.length <= max ? linea : `${linea.slice(0, max - 1).replace(/[;,]?\s+\S*$/, '')}.`;
}

/**
 * El resumen del municipio con lo que hay guardado en disco, sin salir a la red (para el corpus de la IA al arrancar).
 * null si falta el DIVIPOLA o no hay ninguna fuente con datos.
 */
export async function resumenGuardado(datos) {
  let divipola;
  try { divipola = divipolaDe(datos); } catch { return null; }
  const sinRed = crearClienteSoda({ fetch: () => Promise.reject(new Error('sin red')) });
  const fuentes = await Promise.all(fuentesActivas().map(async (f) => { try { return ficha(f, await f.cargar(sinRed, divipola)); } catch { return ficha(f, null, true); } }));
  if (!fuentes.some((f) => f.estado === 'en_uso')) return null;
  return { divipola, municipio: datos.territorio?.municipio ?? null, portal: `https://${HOST_SODA}`, fuentes: fuentes.filter((f) => f.estado === 'en_uso'), convenio: convenio() };
}
