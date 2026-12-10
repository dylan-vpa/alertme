// Datos abiertos reales de Barranquilla (web/public/abiertos) como contexto para la IA y para las fichas.
//
// Las capas son las del mapa (docs/datos-abiertos-barranquilla.md): 264 tramos de arroyos, 189 barrios del POT
// (12 con plan comunitario de gestión del riesgo), 1.202 sectores, suelo de protección y cuenca Mallorquín,
// ciénagas y perímetro urbano, más los 21 planes comunitarios y escolares de datos.gov.co.
//
// Todo se cruza en este equipo, con geometría simple (proyección local en metros): nada sale a la red.
// El resultado se recorta por zona o por punto, para que el prompt reciba solo lo de ese lugar y no las capas enteras.
// Son datos públicos y de referencia: no cambian el puntaje ni las cifras del modelo de riesgo.
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(import.meta.dirname, '../../web/public/abiertos');
const LAT0 = 10.98; // Barranquilla
const KX = 111_320 * Math.cos((LAT0 * Math.PI) / 180), KY = 110_574;
const xy = ([lon, lat]) => [lon * KX, lat * KY];

/** A cuántos metros un arroyo, un suelo de protección o una ciénaga cuentan como «cerca». */
export const RADIO = { arroyo_punto: 600, arroyo_zona: 300, proteccion: 300, cienaga: 1500 };

export const FUENTE_ABIERTOS = 'Datos abiertos de Barranquilla: arroyos y capas del POT (Alcaldía), planes comunitarios (datos.gov.co), sectores (Secretaría de Salud)';

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const clave = (s) => sinTildes(s).replace(/^(barrio|urbanizacion|urb\.?)\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Texto limpio para un prompt: sin espacios de sobra, sin «#» ni «No. 12» de nomenclatura, sin números de teléfono
 * y sin la palabra «dirección». Así un punto de encuentro público («Calle 85 # 84») no se confunde con la dirección
 * de una vivienda y la tarea puede seguir yendo a QVAC Fabric (ver aptaFabric en server/ia/fabric.js).
 */
export function limpiar(s) {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .replace(/([a-záéíóúñ])\.(?=[A-ZÁÉÍÓÚÑ])/g, '$1. ')
    .replace(/(?<!\d)(\+?57[\s-]?)?(3\d{2}|60\d)[\s-]?\d{3}[\s-]?\d{4}(?!\d)/g, '(número omitido)')
    .replace(/\s*#\s*/g, ' con ')
    .replace(/\bn[o°º]\.?\s*(?=\d)/gi, 'con ')
    .replace(/\ben direcci[oó]n (a|al|hacia)\b/gi, 'hacia')
    .replace(/direcci[oó]n/gi, 'sentido')
    .replace(/[•·▪]/g, ' ')
    .replace(/\s*;\s*/g, '; ')
    .replace(/\.;/g, ';')
    .replace(/;(\s*;)+/g, ';')
    .replace(/\s+([.,;])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Corta en el último separador antes de `max` caracteres. */
export function recortar(s, max) {
  s = limpiar(s);
  if (s.length <= max) return s;
  const corte = s.slice(0, max);
  const i = Math.max(corte.lastIndexOf(';'), corte.lastIndexOf('.'), corte.lastIndexOf(','));
  return (i > max * 0.5 ? corte.slice(0, i) : corte.replace(/\s+\S*$/, '')) + '…';
}

// ---------- Geometría ----------
function caja(puntos) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of puntos) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
  return [a, b, c, d];
}
const cajasCerca = (p, q, m = 0) => p[0] - m <= q[2] && q[0] - m <= p[2] && p[1] - m <= q[3] && q[1] - m <= p[3];

function dentroAnillo(p, anillo) {
  let d = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const a = anillo[i], b = anillo[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) d = !d;
  }
  return d;
}
const dentroPoligono = (p, pol) => dentroAnillo(p, pol[0]) && !pol.slice(1).some((h) => dentroAnillo(p, h));
const dentroDe = (p, polis) => polis.some((pol) => dentroPoligono(p, pol));

function aSegmento(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
function aLinea(p, linea) {
  let d = Infinity;
  for (let i = 1; i < linea.length; i++) d = Math.min(d, aSegmento(p, linea[i - 1], linea[i]));
  return d;
}
/** Distancia de un punto a un conjunto de polígonos (0 si cae dentro). */
function aPoligonos(p, polis) {
  if (dentroDe(p, polis)) return 0;
  let d = Infinity;
  for (const pol of polis) for (const anillo of pol) d = Math.min(d, aLinea(p, anillo));
  return d;
}
const poligonosDe = (g) => (g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : [])
  .map((pol) => pol.map((anillo) => anillo.map(xy)));
const lineasDe = (g) => (g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : []).map((l) => l.map(xy));
const verticesDe = (polis) => polis.flatMap((pol) => pol[0]);
/** Vértices del anillo exterior, a lo sumo `n` (para cruzar polígonos grandes sin recorrer cada vértice). */
const muestra = (pts, n = 400) => (pts.length <= n ? pts : pts.filter((_, i) => i % Math.ceil(pts.length / n) === 0));

/** Distancia entre dos conjuntos de polígonos: 0 si se tocan o uno contiene al otro (aproximada por vértices). */
function entrePoligonos(A, B) {
  const va = muestra(verticesDe(A)), vb = muestra(verticesDe(B));
  if (va.some((p) => dentroDe(p, B)) || vb.some((p) => dentroDe(p, A))) return 0;
  let d = Infinity;
  for (const p of va) for (const pol of B) d = Math.min(d, aLinea(p, pol[0]));
  for (const p of vb) for (const pol of A) d = Math.min(d, aLinea(p, pol[0]));
  return d;
}

// ---------- Carga de las capas (una vez, de disco) ----------
let capas = null;
let directorio = DIR;

/** Solo para pruebas: lee las capas de otra carpeta (null vuelve a la de siempre). */
export function _usarDirectorio(dir) { directorio = dir ?? DIR; capas = null; cacheZona.clear(); cacheBarrio.clear(); }

function leer(nombre) {
  try { return JSON.parse(fs.readFileSync(path.join(directorio, nombre), 'utf8')); } catch { return null; }
}

function detalleArroyo(d) {
  const partes = String(d ?? '').split(' · ');
  const cuenca = partes.find((p) => p.startsWith('Cuenca '))?.replace(/^Cuenca /, '').replace('Mallorquin', 'Mallorquín').replace('Rio', 'Río') ?? null;
  return { cuenca };
}

/** Las capas preparadas, o null si faltan los archivos (p. ej. sin correr scripts/datos-barranquilla.mjs). */
export function capasBarranquilla() {
  if (capas) return capas.ok ? capas : null;
  const geo = (id) => leer(`${id}-barranquilla.geojson`)?.features ?? [];
  const planes = leer('planes-comunitarios-barranquilla.json') ?? [];
  const barriosF = geo('barrios');
  if (!barriosF.length) { capas = { ok: false }; return null; }

  const planPorClave = new Map(planes.map((p) => [clave(p.barrio), p]));
  const barrios = barriosF.map((f) => {
    const p = f.properties, polis = poligonosDe(f.geometry);
    const doc = planPorClave.get(clave(p.nombre));
    const plan = p.clase === 'con plan' || doc ? {
      documento: doc?.documento ?? `Plan comunitario de gestión del riesgo del barrio ${p.nombre}`,
      fecha: (String(doc?.fecha ?? p.plan_fecha ?? '').match(/(19|20)\d{2}/) ?? [null])[0],
      fenomenos: limpiar(doc?.fenomenos_naturales ?? p.plan_fenomenos ?? ''),
      puntos_de_encuentro: limpiar(doc?.puntos_de_encuentro ?? p.plan_encuentro ?? ''),
      rutas_de_evacuacion: limpiar(doc?.rutas_de_evacuacion ?? p.plan_rutas ?? ''),
      acciones: limpiar(doc?.acciones ?? ''),
    } : null;
    return { nombre: p.nombre, localidad: p.localidad ?? null, polis, caja: caja(verticesDe(polis)), plan };
  });
  const sectores = geo('sectores').map((f) => { const polis = poligonosDe(f.geometry); return { nombre: f.properties.nombre, polis, caja: caja(verticesDe(polis)) }; });
  const arroyos = geo('arroyos').map((f) => {
    const p = f.properties, lineas = lineasDe(f.geometry);
    return { nombre: p.nombre, codigo: p.codigo ?? null, estado: p.clase ?? 'sin dato', longitud_m: Number(p.longitud_m) || 0, ...detalleArroyo(p.detalle), lineas, caja: caja(lineas.flat()) };
  });
  const area = (id) => geo(id).map((f) => { const polis = poligonosDe(f.geometry); return { nombre: f.properties.nombre, polis, caja: caja(verticesDe(polis)) }; });
  capas = { ok: true, barrios, sectores, arroyos, proteccion: area('proteccion'), cienagas: area('cienagas'), perimetro: area('perimetro'), planes };
  return capas;
}

const listaY = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

// ---------- Arroyos agrupados por nombre ----------
function agruparArroyos(tramos) {
  const por = new Map();
  for (const { a, d } of tramos) {
    const k = `${a.nombre}|${a.codigo ?? ''}`;
    const g = por.get(k) ?? { nombre: a.nombre, codigo: a.codigo, cuenca: a.cuenca, estados: new Set(), distancia_m: Infinity, longitud_m: 0 };
    g.estados.add(a.estado); g.distancia_m = Math.min(g.distancia_m, d); g.longitud_m += a.longitud_m;
    por.set(k, g);
  }
  return [...por.values()]
    .map((g) => ({ nombre: g.nombre, codigo: g.codigo, cuenca: g.cuenca, estado: listaY([...g.estados].filter((e) => e !== 'sin dato')) || 'sin dato', distancia_m: Math.round(g.distancia_m), longitud_m: Math.round(g.longitud_m) }))
    .sort((x, y) => x.distancia_m - y.distancia_m || y.longitud_m - x.longitud_m);
}

const plano = (b) => ({ nombre: b.nombre, localidad: b.localidad });
const conPlan = (b) => ({ barrio: b.nombre, ...b.plan });

/**
 * Entorno real de un punto (dirección ubicada, toque en el mapa, GPS o una vivienda de la muestra).
 * { barrio, sector, suelo_urbano, arroyos: [≤3], proteccion, cienaga, plan_comunitario } o null sin capas.
 */
export function entornoPunto(lon, lat) {
  const c = capasBarranquilla();
  if (!c || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  const p = xy([lon, lat]);
  const enCaja = (x, m = 0) => cajasCerca([p[0], p[1], p[0], p[1]], x.caja, m);
  const barrio = c.barrios.find((b) => enCaja(b) && dentroDe(p, b.polis)) ?? null;
  const sector = c.sectores.find((s) => enCaja(s) && dentroDe(p, s.polis)) ?? null;
  const arroyos = agruparArroyos(c.arroyos.filter((a) => enCaja(a, RADIO.arroyo_punto))
    .map((a) => ({ a, d: Math.min(...a.lineas.map((l) => aLinea(p, l))) })).filter((x) => x.d <= RADIO.arroyo_punto)).slice(0, 3);
  const cercano = (lista, radio) => {
    let mejor = null;
    for (const x of lista) {
      if (!enCaja(x, radio)) continue;
      const d = aPoligonos(p, x.polis);
      if (d <= radio && (!mejor || d < mejor.distancia_m)) mejor = { nombre: x.nombre, distancia_m: Math.round(d) };
    }
    return mejor;
  };
  return {
    barrio: barrio ? plano(barrio) : null,
    sector: sector?.nombre ?? null,
    suelo_urbano: c.perimetro.some((x) => enCaja(x) && dentroDe(p, x.polis)),
    arroyos,
    proteccion: cercano(c.proteccion, RADIO.proteccion),
    cienaga: cercano(c.cienagas, RADIO.cienaga),
    plan_comunitario: barrio?.plan ? conPlan(barrio) : null,
  };
}

const cacheZona = new Map();
const SIN_NOMBRE = 'Ciénaga o cuerpo de agua';

/**
 * Entorno real de una zona de amenaza de la muestra: barrios del POT que toca, arroyos que la cruzan o pasan cerca,
 * suelo de protección, ciénagas y planes comunitarios de esos barrios. Se calcula una vez por zona.
 */
export function entornoZona(datos, idZona) {
  const c = capasBarranquilla();
  if (!c) return null;
  const k = `${idZona}`;
  const feats = (datos.zonas?.features ?? []).filter((f) => f.properties?.id_zona === idZona && f.properties?.elemento === 'zona');
  const firma = feats.map((f) => JSON.stringify(f.geometry?.coordinates?.[0]?.[0] ?? '')).join('|');
  if (cacheZona.get(k)?.firma === firma) return cacheZona.get(k).valor;
  const polis = feats.flatMap((f) => poligonosDe(f.geometry));
  if (!polis.length) return null;
  const valor = entornoPoligonos(c, polis);
  cacheZona.set(k, { firma, valor });
  return valor;
}

/** Lo que rodea a un conjunto de polígonos: barrios del POT, arroyos, suelo de protección, ciénagas y planes. */
function entornoPoligonos(c, polis, { radioArroyo = RADIO.arroyo_zona } = {}) {
  const cz = caja(verticesDe(polis));
  const barrios = c.barrios.filter((b) => cajasCerca(cz, b.caja) && entrePoligonos(polis, b.polis) === 0);
  const tramos = [];
  for (const a of c.arroyos) {
    if (!cajasCerca(cz, a.caja, radioArroyo)) continue;
    let d = Infinity;
    for (const l of a.lineas) for (const v of l) { d = Math.min(d, aPoligonos(v, polis)); if (!d) break; }
    if (d <= radioArroyo) tramos.push({ a, d });
  }
  const cerca = (lista, radio) => lista.filter((x) => cajasCerca(cz, x.caja, radio))
    .map((x) => ({ nombre: x.nombre, distancia_m: Math.round(entrePoligonos(polis, x.polis)) }))
    .filter((x) => x.distancia_m <= radio).sort((a, b) => a.distancia_m - b.distancia_m);
  const proteccion = cerca(c.proteccion, RADIO.proteccion);
  const cienagas = cerca(c.cienagas, RADIO.cienaga);
  return {
    barrios: barrios.map(plano),
    arroyos: agruparArroyos(tramos),
    proteccion: proteccion.length ? { areas: proteccion.length, distancia_m: proteccion[0].distancia_m, tipos: [...new Set(proteccion.map((x) => x.nombre))] } : null,
    // Primero las ciénagas con nombre; si no hay ninguna, el cuerpo de agua sin nombre más cercano.
    cienagas: (cienagas.some((x) => x.nombre !== SIN_NOMBRE) ? cienagas.filter((x) => x.nombre !== SIN_NOMBRE) : cienagas).slice(0, 3),
    planes_comunitarios: barrios.filter((b) => b.plan).map(conPlan),
  };
}

/** Busca un barrio del POT por nombre dentro de un texto («riesgo en Rebolo», «/barrio la luz»). El nombre más largo gana. */
export function buscarBarrioPot(texto) {
  const c = capasBarranquilla();
  if (!c) return null;
  const q = ` ${clave(texto)} `;
  const hits = c.barrios.filter((b) => { const k = clave(b.nombre); return k.length >= 3 && q.includes(` ${k} `); });
  return hits.sort((a, b) => clave(b.nombre).length - clave(a.nombre).length)[0]?.nombre ?? null;
}

const cacheBarrio = new Map();
/**
 * Ficha real de un barrio del POT (de los 189): localidad, área, sectores, arroyos que lo cruzan o pasan a menos de
 * 100 m, suelo de protección, ciénagas, su plan comunitario y las zonas de amenaza de la muestra que lo tocan.
 */
export function entornoBarrio(nombre, datos = null) {
  const c = capasBarranquilla();
  if (!c || !nombre) return null;
  const b = c.barrios.find((x) => clave(x.nombre) === clave(nombre));
  if (!b) return null;
  if (!cacheBarrio.has(b.nombre)) {
    const e = entornoPoligonos(c, b.polis, { radioArroyo: 100 });
    const sectores = c.sectores.filter((s) => cajasCerca(b.caja, s.caja) && dentroDe(centroide(s.polis), b.polis)).length;
    const [x, y] = centroide(b.polis);
    cacheBarrio.set(b.nombre, {
      nombre: b.nombre, localidad: b.localidad, centro: [+(x / KX).toFixed(5), +(y / KY).toFixed(5)],
      bbox: [b.caja[0] / KX, b.caja[1] / KY, b.caja[2] / KX, b.caja[3] / KY].map((v) => +v.toFixed(5)),
      area_ha: Math.round(areaPoligonos(b.polis) / 1e4 * 10) / 10, sectores,
      vecinos: e.barrios.filter((x) => x.nombre !== b.nombre).map((x) => x.nombre),
      arroyos: e.arroyos, proteccion: e.proteccion, cienagas: e.cienagas,
      plan_comunitario: b.plan ? conPlan(b) : null,
    });
  }
  const r = { ...cacheBarrio.get(b.nombre) };
  // Zonas de amenaza de la muestra (sintética) que tocan el barrio: el puente con el plan de AlertMe.
  if (datos?.zonas) {
    const ids = new Set();
    for (const f of datos.zonas.features ?? []) {
      if (f.properties?.elemento !== 'zona' || ids.has(f.properties.id_zona)) continue;
      if (entrePoligonos(poligonosDe(f.geometry), b.polis) === 0) ids.add(f.properties.id_zona);
    }
    r.zonas_muestra = [...ids];
  }
  return r;
}

function areaPoligonos(polis) {
  let a = 0;
  for (const pol of polis) pol.forEach((anillo, i) => {
    let s = 0;
    for (let j = 0, k = anillo.length - 1; j < anillo.length; k = j++) s += (anillo[k][0] + anillo[j][0]) * (anillo[k][1] - anillo[j][1]);
    a += (i ? -1 : 1) * Math.abs(s / 2);
  });
  return a;
}
function centroide(polis) {
  const v = verticesDe(polis);
  return [v.reduce((s, p) => s + p[0], 0) / v.length, v.reduce((s, p) => s + p[1], 0) / v.length];
}

/** Texto corto del barrio para el chat y el prompt. */
export function textoBarrio(e, { max = 900 } = {}) {
  if (!e) return '';
  const lineas = [`${e.nombre}${e.localidad ? `, localidad ${e.localidad}` : ''}: ${String(e.area_ha).replace('.', ',')} ha y ${e.sectores} sectores${e.vecinos.length ? `; limita con ${e.vecinos.slice(0, 6).join(', ')}` : ''}.`];
  const resto = textoEntorno({ barrio: null, suelo_urbano: true, arroyos: e.arroyos, proteccion: e.proteccion ? { nombre: e.proteccion.tipos[0], distancia_m: e.proteccion.distancia_m } : null, cienaga: e.cienagas[0] ?? null, plan_comunitario: e.plan_comunitario, radio_arroyo: 100, lugar: 'barrio' }, { max: max - lineas[0].length - 1 });
  return [...lineas, resto].filter(Boolean).join('\n');
}

// ---------- Texto para el prompt ----------
const m = (d) => (d === 0 ? 'la cruza' : d >= 1000 ? `a ${String(Math.round(d / 100) / 10).replace('.', ',')} km` : `a ${Math.round(d / 10) * 10} m`);
const arroyoTexto = (a, enZona) => `${a.nombre}${a.codigo ? ` (${a.codigo})` : ''}, ${a.estado}${a.cuenca ? `, cuenca ${a.cuenca}` : ''}, ${a.distancia_m === 0 ? (enZona ? 'pasa por la zona' : 'lo cruza') : m(a.distancia_m)}`;

function lineasPlan(p, { corto = false } = {}) {
  const max = corto ? 160 : 260;
  return [
    `Plan comunitario de gestión del riesgo de ${p.barrio}${p.fecha ? ` (${p.fecha})` : ''}`,
    p.fenomenos && `fenómenos: ${recortar(p.fenomenos, 120)}`,
    p.puntos_de_encuentro && `puntos de encuentro: ${recortar(p.puntos_de_encuentro, max)}`,
    p.rutas_de_evacuacion && `rutas de evacuación: ${recortar(p.rutas_de_evacuacion, max)}`,
  ].filter(Boolean).join('; ') + '.';
}

/**
 * Líneas de contexto, ya recortadas, de un entorno de zona o de punto. `max` es el tope de caracteres en total:
 * se quitan primero los planes comunitarios de más (quedan los del primer barrio), luego los arroyos lejanos.
 */
export function textoEntorno(e, { max = 900, zona = false } = {}) {
  if (!e) return '';
  // De más completo a más corto: se usa la primera versión que quepa en `max`.
  const versiones = zona
    ? [{ b: 8, a: 5, planes: 'todos' }, { b: 8, a: 5, planes: 'uno' }, { b: 6, a: 3, planes: 'uno' }, { b: 4, a: 2, planes: 'uno', sinExtras: true }]
    : [{ a: 3, planes: 'todos' }, { a: 2, planes: 'uno' }, { a: 1, planes: 'uno', sinExtras: true }];
  let texto = '';
  for (const v of versiones) {
    texto = componerEntorno(e, zona, v);
    if (texto.length <= max) return texto;
  }
  // Ni la versión más corta cabe: se quedan las líneas enteras que quepan, en orden.
  const out = [];
  for (const x of texto.split('\n')) { if ([...out, x].join('\n').length > max) break; out.push(x); }
  return out.length ? out.join('\n') : recortar(texto, max);
}

function componerEntorno(e, zona, { b = 8, a, planes: cuantos, sinExtras = false }) {
  const l = [];
  if (zona) {
    if (e.barrios.length) l.push(`Barrios del POT que toca la zona: ${e.barrios.slice(0, b).map((x) => `${x.nombre}${x.localidad ? ` (${x.localidad})` : ''}`).join(', ')}${e.barrios.length > b ? ` y ${e.barrios.length - b} más` : ''}.`);
  } else {
    if (e.barrio) l.push(`Barrio según el POT: ${e.barrio.nombre}${e.barrio.localidad ? `, localidad ${e.barrio.localidad}` : ''}${e.sector ? `; sector ${e.sector}` : ''}.`);
    if (!e.suelo_urbano) l.push('Queda fuera del perímetro urbano del POT.');
  }
  const arroyos = e.arroyos.slice(0, a);
  if (arroyos.length) {
    // Si todos son de la misma cuenca, se dice una vez.
    const cuencas = [...new Set(arroyos.map((x) => x.cuenca).filter(Boolean))];
    const una = cuencas.length === 1 ? cuencas[0] : null;
    const resto = e.arroyos.length - arroyos.length;
    l.push(`Arroyos reales (Alcaldía) ${zona ? 'que cruzan la zona o pasan cerca' : 'cerca'}${una ? `, cuenca ${una}` : ''}: ${arroyos.map((x) => arroyoTexto(una ? { ...x, cuenca: null } : x, zona)).join('; ')}${resto > 0 ? `; y ${resto} más` : ''}.`);
  } else l.push(`Sin arroyos del inventario de la Alcaldía a menos de ${e.radio_arroyo ?? (zona ? RADIO.arroyo_zona : RADIO.arroyo_punto)} m.`);
  if (!sinExtras) {
    if (zona && e.proteccion) l.push(`Suelo de protección del POT: ${e.proteccion.areas} ${e.proteccion.areas === 1 ? 'área' : 'áreas'} ${e.proteccion.distancia_m === 0 ? 'dentro de la zona o tocándola' : m(e.proteccion.distancia_m)} (${e.proteccion.tipos.join('; ')}).`);
    if (!zona && e.proteccion) l.push(`${e.proteccion.nombre}: ${e.proteccion.distancia_m === 0 ? (e.lugar === 'barrio' ? 'dentro del barrio o en su borde' : 'el punto cae dentro') : m(e.proteccion.distancia_m)}.`);
    const cien = zona ? e.cienagas : e.cienaga ? [e.cienaga] : [];
    if (cien.length) l.push(`Cuerpos de agua cercanos: ${cien.map((x) => `${x.nombre} ${x.distancia_m === 0 ? (zona ? 'dentro de la zona' : e.lugar === 'barrio' ? 'dentro del barrio' : 'en el punto') : m(x.distancia_m)}`).join('; ')}.`);
  }
  const planes = zona ? e.planes_comunitarios : e.plan_comunitario ? [e.plan_comunitario] : [];
  if (cuantos === 'todos') l.push(...planes.map((p) => lineasPlan(p)));
  else if (planes.length) {
    l.push(lineasPlan(planes[0], { corto: true }));
    if (planes.length > 1) l.push(`También tienen plan comunitario: ${planes.slice(1).map((p) => p.barrio).join(', ')}.`);
  }
  return l.join('\n');
}

// ---------- Resumen de la ciudad (para la búsqueda de documentos) ----------
/** Documentos para el corpus: uno por plan comunitario o escolar, uno por zona y un resumen de arroyos. */
export function documentosAbiertos(datos) {
  const c = capasBarranquilla();
  if (!c) return [];
  const docs = [];
  for (const p of c.planes) {
    docs.push({
      id: `abiertos:plan:${clave(p.barrio).replace(/ /g, '-')}`,
      texto: `${limpiar(p.documento)} (${p.barrio}, localidad ${p.localidad}${(String(p.fecha).match(/(19|20)\d{2}/) ?? [])[0] ? `, ${String(p.fecha).match(/(19|20)\d{2}/)[0]}` : ''}). ` +
        `Fenómenos: ${limpiar(p.fenomenos_naturales)}. Puntos de encuentro: ${limpiar(p.puntos_de_encuentro)}. Rutas de evacuación: ${limpiar(p.rutas_de_evacuacion) || 'no registradas'}. Acciones: ${limpiar(p.acciones)}`,
      fuente: `Plan comunitario de gestión del riesgo: ${p.barrio} (datos.gov.co, 9hmq-wa9y)`, tipo: 'datos_abiertos',
    });
  }
  for (const z of datos.plan ?? []) {
    const t = textoEntorno(entornoZona(datos, z.id_zona), { zona: true, max: 1200 });
    if (t) docs.push({ id: `abiertos:zona:${z.id_zona}`, texto: `Entorno real de la zona ${z.id_zona} "${z.nombre_zona}" según datos abiertos de Barranquilla. ${t}`, fuente: `Datos abiertos de Barranquilla, zona ${z.id_zona}`, tipo: 'datos_abiertos' });
  }
  const est = {}, cue = {};
  for (const a of c.arroyos) { est[a.estado] = (est[a.estado] ?? 0) + a.longitud_m; if (a.cuenca) cue[a.cuenca] = (cue[a.cuenca] ?? 0) + 1; }
  const sinCanalizar = [...new Set(c.arroyos.filter((a) => a.estado === 'sin canalizar').map((a) => a.nombre))];
  const km = (v) => String(Math.round(v / 100) / 10).replace('.', ',');
  docs.push({
    id: 'abiertos:arroyos',
    texto: `Arroyos de Barranquilla (inventario de la Alcaldía, portal ArcGIS): ${c.arroyos.length} tramos, unos ${km(Object.values(est).reduce((a, b) => a + b, 0))} km. ` +
      `Por estado: ${Object.entries(est).sort((a, b) => b[1] - a[1]).map(([e, v]) => `${e} ${km(v)} km`).join(', ')}. Por cuenca: ${Object.entries(cue).map(([k, v]) => `${k} ${v} tramos`).join(', ')}. ` +
      `Arroyos con tramos sin canalizar: ${sinCanalizar.slice(0, 40).join(', ')}${sinCanalizar.length > 40 ? ` y ${sinCanalizar.length - 40} más` : ''}.`,
    fuente: 'Arroyos de Barranquilla (Alcaldía, datos abiertos)', tipo: 'datos_abiertos',
  });
  docs.push({
    id: 'abiertos:resumen',
    texto: `Datos abiertos reales de Barranquilla cargados en AlertMe: ${c.barrios.length} barrios del POT (${c.barrios.filter((b) => b.plan).length} con plan comunitario de gestión del riesgo), ${c.sectores.length} sectores, ${c.arroyos.length} tramos de arroyos, ${c.proteccion.length} áreas de suelo de protección y de la cuenca Mallorquín, ${c.cienagas.length} ciénagas y cuerpos de agua y el perímetro urbano. ` +
      `Hay ${c.planes.length} planes comunitarios y escolares publicados en datos.gov.co. Son capas de referencia: no cambian el puntaje del modelo de riesgo, que usa la muestra sintética del reto.`,
    fuente: 'Datos abiertos de Barranquilla (docs/datos-abiertos-barranquilla.md)', tipo: 'datos_abiertos',
  });
  return docs;
}
