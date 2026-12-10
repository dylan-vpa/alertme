// Casos por muestra: cada muestra nueva (un .zip o los CSV sueltos que sube Prevención desde la app) se guarda como un
// caso aparte en data/casos/<id>/ y se modela con el mismo flujo que la muestra del territorio (validación, riesgo,
// medidas, costeo, plan por zona e indicadores). Así un caso futuro tiene sus propias zonas y su propio plan, y se
// puede comparar con los demás. La muestra del territorio queda como caso base («muestra») y no se toca.
//
// Si la muestra no trae el mapa de amenazas (zonas_amenaza.geojson), o trae viviendas sin zona, AlertMe propone
// zonas: agrupa las viviendas del mismo tipo de amenaza que están a menos de 400 m entre sí y dibuja el contorno de
// cada grupo. Son «zonas propuestas»: sirven para priorizar mientras llega el estudio de amenaza oficial, no lo reemplazan.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { cargarTerritorio, cargarTodo, construirDatos, parseCsv } from './index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIR_CASOS = () => path.resolve(process.env.DIR_CASOS || path.join(ROOT, 'data/casos'));
export const DISTANCIA_GRUPO_M = 400;
const MARGEN_M = 60;
const MIN_GRUPO = 3;
const MAX_BYTES = 40 * 1024 * 1024;

/** Qué archivo de la muestra es cada uno, por su nombre. */
const TIPOS = [
  ['inmuebles', /inmueble/i, '.csv'],
  ['hogares', /hogar/i, '.csv'],
  ['eventos', /evento/i, '.csv'],
  ['estaciones', /estacion/i, '.csv'],
  ['lluvia', /lluvia/i, '.csv'],
  ['costos', /costo/i, '.csv'],
  ['zonas', /zona|amenaza/i, '.geojson'],
];
const PREFIJO = { inundacion: 'ZI', deslizamiento: 'ZD', incendio_forestal: 'ZF' };
const NOMBRE_AMENAZA = { inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio forestal' };

const modelados = new Map(); // id → datos modelados (en memoria)

const slug = (t) => String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'caso';
const idValido = (id) => /^[a-z0-9-]{1,60}$/.test(String(id));

/** Reconoce los archivos de la muestra (nombre → tipo). Ignora carpetas, diccionarios y README. */
export function clasificarArchivos(archivos) {
  const out = {};
  for (const [nombre, contenido] of Object.entries(archivos)) {
    const base = path.basename(nombre);
    if (/diccionario|readme|^\._/i.test(base)) continue;
    const ext = path.extname(base).toLowerCase();
    const tipo = TIPOS.find(([, re, e]) => re.test(base) && (ext === e || (e === '.geojson' && ext === '.json')))?.[0];
    if (tipo && !out[tipo]) out[tipo] = contenido;
  }
  return out;
}

/** Abre un .zip y devuelve { nombre: texto } de sus CSV y GeoJSON. */
export async function leerZip(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const out = {};
  for (const f of Object.values(zip.files)) {
    if (f.dir || !/\.(csv|geojson|json)$/i.test(f.name) || /__MACOSX/.test(f.name)) continue;
    out[f.name] = await f.async('string');
  }
  return out;
}

// ------------------------------------------------------------------ zonas propuestas
const R = 6371000;
const aMetros = (lat0) => { const k = Math.PI / 180; return { x: (lon) => lon * k * R * Math.cos(lat0 * k), y: (lat) => lat * k * R }; };
const dist = (a, b) => { const k = Math.PI / 180, dLat = (b.lat - a.lat) * k, dLon = (b.lon - a.lon) * k; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * k) * Math.cos(b.lat * k) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };

/** Envolvente convexa (cadena monótona) de puntos [lon, lat]; anillo cerrado. */
function envolvente(pts) {
  const p = [...new Map(pts.map((q) => [q.join(','), q])).values()].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return null;
  const cruz = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cruz(lo.at(-2), lo.at(-1), q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (hi.length >= 2 && cruz(hi.at(-2), hi.at(-1), q) <= 0) hi.pop(); hi.push(q); }
  const anillo = [...lo.slice(0, -1), ...hi.slice(0, -1)];
  return [...anillo, anillo[0]].map(([x, y]) => [Math.round(x * 1e6) / 1e6, Math.round(y * 1e6) / 1e6]);
}
/** Contorno de un grupo: envolvente de un círculo de MARGEN_M alrededor de cada vivienda. */
function contorno(puntos) {
  const lat0 = puntos[0].lat, dLat = MARGEN_M / 111320, dLon = MARGEN_M / (111320 * Math.cos(lat0 * Math.PI / 180));
  const pts = [];
  for (const q of puntos) for (let i = 0; i < 12; i++) { const a = (i / 12) * 2 * Math.PI; pts.push([q.lon + dLon * Math.cos(a), q.lat + dLat * Math.sin(a)]); }
  return envolvente(pts);
}
const moda = (xs) => { const c = new Map(); for (const x of xs) if (x) c.set(x, (c.get(x) ?? 0) + 1); return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''; };
const mediana = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

/**
 * Propone zonas para las viviendas sin zona conocida. Agrupa por tipo de amenaza (enlace simple a ≤ 400 m).
 * Devuelve { features, asignacion: Map(id_inmueble → id_zona), zonas: [...] }. No modifica las filas.
 * @param filas  filas de inmuebles.csv (objetos con id_inmueble, tipo_amenaza, latitud, longitud, barrio, localidad, nivel_amenaza)
 * @param idsExistentes ids de zona que ya trae la muestra (se continúa la numeración)
 * @param umbrales umbral de lluvia de referencia por tipo de amenaza (mm/h)
 */
export function proponerZonas(filas, idsExistentes = new Set(), umbrales = {}) {
  const sinZona = filas
    .filter((f) => !f.id_zona?.trim() || !idsExistentes.has(f.id_zona.trim()))
    .map((f) => ({ f, lat: Number(f.latitud), lon: Number(f.longitud), tipo: String(f.tipo_amenaza ?? '').trim().toLowerCase() }))
    .filter((q) => Number.isFinite(q.lat) && Number.isFinite(q.lon) && q.tipo && Math.abs(q.lat) <= 90 && Math.abs(q.lon) <= 180);
  // Coordenadas invertidas (la validación las corrige después): se voltean aquí para que no estiren el contorno; y lo
  // que quede a más de 50 km del centro de la muestra no entra a ninguna zona (la validación lo excluye).
  if (sinZona.length) {
    const centro = { lat: mediana(sinZona.map((q) => q.lat)), lon: mediana(sinZona.map((q) => q.lon)) };
    for (const q of sinZona) if (dist(q, centro) > 50000 && dist({ lat: q.lon, lon: q.lat }, centro) <= 50000) [q.lat, q.lon] = [q.lon, q.lat];
    for (let i = sinZona.length - 1; i >= 0; i--) if (dist(sinZona[i], centro) > 50000) sinZona.splice(i, 1);
  }
  const features = [], asignacion = new Map(), zonas = [];
  const usados = new Map();
  for (const id of idsExistentes) { const [pre, n] = id.split('-'); usados.set(pre, Math.max(usados.get(pre) ?? 0, Number(n) || 0)); }
  const tipos = [...new Set(sinZona.map((q) => q.tipo))].sort();
  for (const tipo of tipos) {
    const pts = sinZona.filter((q) => q.tipo === tipo);
    // Enlace simple: unión-búsqueda sobre los pares a ≤ DISTANCIA_GRUPO_M (con una rejilla para no comparar todo con todo).
    const padre = pts.map((_, i) => i);
    const raiz = (i) => (padre[i] === i ? i : (padre[i] = raiz(padre[i])));
    const celda = DISTANCIA_GRUPO_M / 111320, rej = new Map();
    pts.forEach((q, i) => { const k = `${Math.floor(q.lat / celda)},${Math.floor(q.lon / celda)}`; (rej.get(k) ?? rej.set(k, []).get(k)).push(i); });
    pts.forEach((q, i) => {
      const a = Math.floor(q.lat / celda), b = Math.floor(q.lon / celda);
      for (let da = -1; da <= 1; da++) for (let db = -2; db <= 2; db++) for (const j of rej.get(`${a + da},${b + db}`) ?? []) {
        if (j > i && dist(q, pts[j]) <= DISTANCIA_GRUPO_M) padre[raiz(j)] = raiz(i);
      }
    });
    const grupos = new Map();
    pts.forEach((q, i) => (grupos.get(raiz(i)) ?? grupos.set(raiz(i), []).get(raiz(i))).push(q));
    const pre = PREFIJO[tipo] ?? 'ZO';
    let lista = [...grupos.values()].sort((a, b) => b.length - a.length);
    // Grupos de menos de MIN_GRUPO viviendas: se suman al grupo más cercano de la misma amenaza (si lo hay), para no
    // crear «zonas» de una sola casa.
    const grandes = lista.filter((g) => g.length >= MIN_GRUPO);
    if (grandes.length) {
      for (const g of lista.filter((x) => x.length < MIN_GRUPO)) {
        let mejor = grandes[0], dmin = Infinity;
        for (const G of grandes) for (const q of G) { const dd = dist(q, g[0]); if (dd < dmin) { dmin = dd; mejor = G; } }
        mejor.push(...g);
      }
      lista = grandes;
    }
    for (const g of lista) {
      const n = (usados.get(pre) ?? 0) + 1; usados.set(pre, n);
      const id = `${pre}-${String(n).padStart(2, '0')}`;
      const barrios = [...new Set(g.map((q) => q.f.barrio?.trim()).filter(Boolean))];
      const anillo = contorno(g) ?? contorno([...g, { lat: g[0].lat + 1e-5, lon: g[0].lon }, { lat: g[0].lat, lon: g[0].lon + 1e-5 }]);
      const props = {
        id_zona: id,
        nombre_zona: `Zona propuesta de ${NOMBRE_AMENAZA[tipo] ?? tipo} ${moda(g.map((q) => q.f.barrio)) || ''}`.trim(),
        tipo_amenaza: tipo,
        fuente: `Zona propuesta por AlertMe: ${g.length} viviendas a menos de ${DISTANCIA_GRUPO_M} m entre sí (sin estudio de amenaza)`,
        localidad: moda(g.map((q) => q.f.localidad?.trim())),
        barrios: barrios.join(', '),
        umbral_lluvia_mm_h: umbrales[tipo] ?? null,
        nivel_amenaza: 'media',
        elemento: 'zona',
        propuesta: true,
      };
      features.push({ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [anillo] } });
      for (const q of g) asignacion.set(q.f.id_inmueble, id);
      zonas.push({ id_zona: id, nombre_zona: props.nombre_zona, tipo_amenaza: tipo, viviendas: g.length, barrios });
    }
  }
  return { features, asignacion, zonas };
}

// ------------------------------------------------------------------ CSV
const celda = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function aCsv(filas, cabecera) { return [cabecera.join(','), ...filas.map((f) => cabecera.map((k) => celda(f[k])).join(','))].join('\n') + '\n'; }

/** Tipo de amenaza de un evento histórico, por su descripción. */
const amenazaDeEvento = (t) => {
  const s = String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return /incendio/.test(s) ? 'incendio_forestal' : /desliz|agrietam|muro|masa|ladera/.test(s) ? 'deslizamiento' : /inund|encharc|arrastre|creciente|arroyo/.test(s) ? 'inundacion' : null;
};
export const DISTANCIA_EVENTO_M = 600;

/**
 * Con zonas propuestas, los eventos históricos y las estaciones (propios o de la muestra base) traen ids de zona que
 * no son los del caso. Cada evento pasa a la zona de la vivienda más cercana con su misma amenaza (a ≤ 600 m; si no,
 * queda sin zona) y cada zona propuesta queda cubierta por la estación más cercana. Las zonas del mapa propio se respetan.
 */
async function reasignarAZonasPropuestas(dir, A, filas, idsPropios, prop) {
  const casas = filas.filter((f) => prop.asignacion.has(f.id_inmueble)).map((f) => ({ lat: Number(f.latitud), lon: Number(f.longitud), tipo: String(f.tipo_amenaza).trim().toLowerCase(), zona: f.id_zona }));
  const leer = async (k) => { const t = await fs.readFile(path.join(dir, A[k]), 'utf8'); return { filas: parseCsv(t.replace(/^﻿/, '')), cab: t.split(/\r?\n/)[0] }; };
  const ev = await leer('eventos');
  if (ev.filas.length && 'id_zona' in ev.filas[0]) {
    for (const e of ev.filas) {
      if (idsPropios.has(e.id_zona)) continue;
      const tipo = amenazaDeEvento(e.tipo_evento), p = { lat: Number(e.latitud), lon: Number(e.longitud) };
      let mejor = null, dmin = DISTANCIA_EVENTO_M;
      if (Number.isFinite(p.lat) && Number.isFinite(p.lon)) for (const c of casas) if (!tipo || c.tipo === tipo) { const d = dist(p, c); if (d <= dmin) { dmin = d; mejor = c; } }
      e.id_zona = mejor?.zona ?? '';
    }
    await fs.writeFile(path.join(dir, A.eventos), aCsv(ev.filas.filter((e) => e.id_zona), Object.keys(ev.filas[0])));
  }
  const es = await leer('estaciones');
  if (es.filas.length && 'zonas_cubiertas' in es.filas[0]) {
    const cubre = new Map(es.filas.map((s) => [s.id_estacion, String(s.zonas_cubiertas ?? '').split(',').map((z) => z.trim()).filter((z) => idsPropios.has(z))]));
    for (const z of prop.features) {
      const [lon, lat] = z.geometry.coordinates[0].reduce((a, c, _, arr) => [a[0] + c[0] / arr.length, a[1] + c[1] / arr.length], [0, 0]);
      const cerca = es.filas.map((s) => ({ s, d: dist({ lat, lon }, { lat: Number(s.latitud), lon: Number(s.longitud) }) })).filter((x) => Number.isFinite(x.d)).sort((a, b) => a.d - b.d)[0];
      if (cerca) cubre.get(cerca.s.id_estacion).push(z.properties.id_zona);
    }
    for (const s of es.filas) s.zonas_cubiertas = cubre.get(s.id_estacion).join(', ');
    await fs.writeFile(path.join(dir, A.estaciones), aCsv(es.filas, Object.keys(es.filas[0])));
  }
}

// ------------------------------------------------------------------ casos
async function territorioDeCaso(meta) {
  const base = await cargarTerritorio();
  const terr = structuredClone(base);
  terr.datos.contactos_reales = false; // un caso subido nunca habilita avisos a teléfonos reales
  terr.datos.fuente = `Caso «${meta.nombre}» subido desde la app`;
  if (meta.fuera_del_territorio) { delete terr.validacion.caja_municipio; delete terr.capas_contraste; }
  return terr;
}

/** Cifras de un caso para listarlo y compararlo. */
export function resumenCaso(d) {
  const m = d.indicadores.meta;
  const vul = d.indicadores.criticos_vulnerables ?? {};
  const vulPost = d.indicadores.criticos_vulnerables_post ?? {};
  const suma = (o) => Object.values(o).reduce((a, v) => a + (typeof v === 'number' ? v : v?.personas ?? 0), 0);
  return {
    inmuebles: d.inmuebles.length,
    personas: d.inmuebles.reduce((a, i) => a + i.num_personas, 0),
    zonas: d.plan.length,
    zonas_propuestas: d.zonas.features.filter((f) => f.properties?.propuesta && f.properties.elemento === 'zona').length,
    criticos_antes: m.criticos_antes, criticos_despues: m.criticos_despues, reduccion_criticos_pct: m.reduccion_criticos_pct,
    personas_criticas_antes: m.personas_criticas_antes, personas_criticas_despues: m.personas_criticas_despues,
    vulnerables_criticos_antes: suma(vul), vulnerables_criticos_despues: suma(vulPost),
    costo_total_cop: m.costo_total_cop,
    reubicar: d.inmuebles.filter((i) => i.medida === 'reubicar').length,
    mitigar: d.inmuebles.filter((i) => i.medida === 'mitigar').length,
    por_amenaza: Object.fromEntries(['inundacion', 'deslizamiento', 'incendio_forestal'].map((t) => [t, d.inmuebles.filter((i) => i.tipo_amenaza === t).length])),
    excluidos: d.calidad?.excluidos ?? null, confiabilidad_pct: d.calidad?.confiabilidad_global_pct ?? null,
    primera_zona: d.plan[0] ? { id_zona: d.plan[0].id_zona, nombre_zona: d.plan[0].nombre_zona } : null,
  };
}

/** Detalle para la app: resumen, plan por zona (sin datos de hogares) y el contorno de cada zona. */
export function detalleCaso(meta, d) {
  return {
    caso: meta,
    resumen: resumenCaso(d),
    plan: d.plan.map((z) => ({
      id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, localidad: z.localidad, orden: z.orden,
      medida_principal: z.medida_principal, inmuebles: z.inmuebles, personas: z.personas, criticos: z.criticos, criticos_post: z.criticos_post,
      personas_vulnerables_criticas: z.personas_vulnerables_criticas, personas_vulnerables_criticas_post: z.personas_vulnerables_criticas_post,
      costo_total_cop: z.costo_total_cop, umbral_lluvia_mm_h: z.umbral_lluvia_mm_h,
      propuesta: !!d.zonas.features.find((f) => f.properties?.id_zona === z.id_zona)?.properties?.propuesta,
    })),
    zonas: { type: 'FeatureCollection', features: d.zonas.features.filter((f) => f.properties?.elemento === 'zona') },
  };
}

const BASE = { id: 'muestra', nombre: 'Muestra del reto (Barranquilla)', base: true };

async function leerMeta(id) {
  return JSON.parse(await fs.readFile(path.join(DIR_CASOS(), id, 'caso.json'), 'utf8'));
}

/** Datos modelados de un caso (en memoria después de la primera vez). */
export async function datosCaso(id) {
  if (id === 'muestra') return { meta: { ...BASE, resumen: resumenCaso(await cargarTodo()) }, datos: await cargarTodo() };
  if (!idValido(id)) return null;
  let meta;
  try { meta = await leerMeta(id); } catch { return null; }
  if (!modelados.has(id)) modelados.set(id, await construirDatos(await territorioDeCaso(meta), path.join(DIR_CASOS(), id)));
  return { meta, datos: modelados.get(id) };
}

export async function listarCasos() {
  const base = await cargarTodo();
  const lista = [{ ...BASE, resumen: resumenCaso(base) }];
  let dirs = [];
  try { dirs = await fs.readdir(DIR_CASOS(), { withFileTypes: true }); } catch { /* sin casos */ }
  const metas = [];
  for (const e of dirs) if (e.isDirectory() && idValido(e.name)) { try { metas.push(await leerMeta(e.name)); } catch { /* incompleto */ } }
  metas.sort((a, b) => String(b.creado).localeCompare(String(a.creado)));
  return [...lista, ...metas];
}

/**
 * Crea un caso con los archivos de una muestra. `archivos`: { nombre: texto } (de un .zip o de CSV sueltos).
 * Obligatorio: inmuebles. Los demás que falten se toman de la muestra base (y se dice cuáles).
 */
export async function crearCaso({ nombre, archivos }) {
  const tam = Object.values(archivos).reduce((a, t) => a + String(t).length, 0);
  if (tam > MAX_BYTES) throw Object.assign(new Error('La muestra pesa más de 40 MB.'), { status: 413 });
  const dados = clasificarArchivos(archivos);
  if (!dados.inmuebles) throw Object.assign(new Error('Falta el archivo de inmuebles (inmuebles.csv). Es el único obligatorio.'), { status: 400 });
  const terrBase = await cargarTerritorio();
  const A = terrBase.datos.archivos;
  const dirBase = path.resolve(ROOT, terrBase.datos.directorio);
  const filas = parseCsv(String(dados.inmuebles).replace(/^﻿/, ''));
  if (!filas.length) throw Object.assign(new Error('El archivo de inmuebles no tiene filas.'), { status: 400 });
  for (const k of ['id_inmueble', 'tipo_amenaza', 'latitud', 'longitud']) if (!(k in filas[0])) throw Object.assign(new Error(`Al archivo de inmuebles le falta la columna «${k}».`), { status: 400 });

  const nombreLimpio = String(nombre || 'Caso sin nombre').trim().slice(0, 80) || 'Caso sin nombre';
  const ahora = new Date();
  const id = `${slug(nombreLimpio)}-${ahora.toISOString().slice(0, 19).replace(/[-:T]/g, '').slice(2)}`;
  const dir = path.join(DIR_CASOS(), id);
  await fs.mkdir(dir, { recursive: true });

  const advertencias = [];
  const tomados = [];
  for (const k of ['hogares', 'eventos', 'estaciones', 'lluvia', 'costos']) {
    if (dados[k]) await fs.writeFile(path.join(dir, A[k]), String(dados[k]).replace(/^﻿/, ''));
    else { await fs.copyFile(path.join(dirBase, A[k]), path.join(dir, A[k])); tomados.push(k); }
  }
  if (tomados.includes('hogares')) {
    // Sin hogares propios no se copian los de la muestra (no corresponden): se deja la tabla vacía.
    const cab = (await fs.readFile(path.join(dirBase, A.hogares), 'utf8')).split(/\r?\n/)[0];
    await fs.writeFile(path.join(dir, A.hogares), cab + '\n');
    tomados.splice(tomados.indexOf('hogares'), 1);
    advertencias.push('La muestra no trae hogares: la vulnerabilidad social se calcula solo con los datos del inmueble.');
  }
  if (tomados.length) advertencias.push(`No venían ${tomados.join(', ')}: se usan los de la muestra base como referencia.`);

  // Zonas: las de la muestra y, para las viviendas sin zona conocida, zonas propuestas.
  let zonas = { type: 'FeatureCollection', features: [] };
  if (dados.zonas) {
    try { zonas = JSON.parse(String(dados.zonas)); } catch { throw Object.assign(new Error('El mapa de amenazas (GeoJSON) no se pudo leer.'), { status: 400 }); }
    if (!Array.isArray(zonas.features)) throw Object.assign(new Error('El mapa de amenazas no es un FeatureCollection.'), { status: 400 });
  }
  const ids = new Set(zonas.features.map((f) => f.properties?.id_zona).filter(Boolean));
  const baseZonas = JSON.parse(await fs.readFile(path.join(dirBase, A.zonas), 'utf8'));
  const umbrales = {};
  for (const t of Object.keys(PREFIJO)) umbrales[t] = mediana(baseZonas.features.filter((f) => f.properties?.tipo_amenaza === t && f.properties.elemento === 'zona').map((f) => Number(f.properties.umbral_lluvia_mm_h)));
  const prop = proponerZonas(filas, ids, umbrales);
  if (prop.features.length) {
    zonas.features.push(...prop.features);
    for (const f of filas) if (prop.asignacion.has(f.id_inmueble)) f.id_zona = prop.asignacion.get(f.id_inmueble);
    advertencias.push(dados.zonas
      ? `${prop.asignacion.size} viviendas no tenían una zona del mapa de amenazas: se propusieron ${prop.features.length} zonas agrupándolas.`
      : `La muestra no trae mapa de amenazas: se propusieron ${prop.features.length} zonas agrupando las viviendas del mismo tipo de amenaza a menos de ${DISTANCIA_GRUPO_M} m.`);
    if (prop.zonas.some((z) => z.tipo_amenaza === 'inundacion')) advertencias.push('Las zonas propuestas de inundación no tienen el trazado del cauce: la limpieza del cauce no se costea hasta tener esa capa.');
  }
  await fs.writeFile(path.join(dir, A.zonas), JSON.stringify(zonas));
  if (prop.features.length) await reasignarAZonasPropuestas(dir, A, filas, ids, prop);
  const cabecera = Object.keys(filas[0]).includes('id_zona') ? Object.keys(filas[0]) : [...Object.keys(filas[0]), 'id_zona'];
  await fs.writeFile(path.join(dir, A.inmuebles), aCsv(filas, cabecera));

  // ¿Está en el territorio? Si la mayoría de las viviendas cae fuera de la caja del municipio, se valida con la caja de sus zonas.
  const caja = terrBase.validacion?.caja_municipio;
  const fuera = caja ? filas.filter((f) => { const lon = Number(f.longitud), lat = Number(f.latitud); return !(lon >= caja[0] && lon <= caja[2] && lat >= caja[1] && lat <= caja[3]); }).length : 0;
  const meta = {
    id, nombre: nombreLimpio, creado: ahora.toISOString(),
    archivos: Object.keys(dados), tomados_de_la_muestra_base: tomados,
    zonas_propuestas: prop.zonas, fuera_del_territorio: fuera > filas.length / 2,
    advertencias,
  };
  if (meta.fuera_del_territorio) advertencias.push(`La mayoría de las viviendas está fuera de ${terrBase.municipio}: se valida con el contorno de sus propias zonas y sin las capas reales de contraste.`);
  try {
    const d = await construirDatos(await territorioDeCaso(meta), dir);
    modelados.set(id, d);
    meta.resumen = resumenCaso(d);
    if (!d.inmuebles.length) throw new Error('ninguna vivienda pasó la validación');
  } catch (e) {
    await fs.rm(dir, { recursive: true, force: true });
    modelados.delete(id);
    throw Object.assign(new Error(`No se pudo modelar la muestra: ${e.message}`), { status: 400 });
  }
  await fs.writeFile(path.join(dir, 'caso.json'), JSON.stringify(meta, null, 2));
  return meta;
}

export async function borrarCaso(id) {
  if (id === 'muestra' || !idValido(id)) throw Object.assign(new Error('La muestra base no se borra.'), { status: 400 });
  modelados.delete(id);
  await fs.rm(path.join(DIR_CASOS(), id), { recursive: true, force: true });
  return { borrado: id };
}

/** Compara varios casos: el resumen de cada uno lado a lado y las diferencias contra el primero. */
export async function compararCasos(ids) {
  const casos = [];
  for (const id of ids.slice(0, 4)) { const c = await datosCaso(id); if (c) casos.push({ id, nombre: c.meta.nombre, base: !!c.meta.base, resumen: resumenCaso(c.datos) }); }
  return { casos };
}
