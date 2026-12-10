// Geocodificador local por nomenclatura: «Calle 60 # 28-12» → el cruce de la Calle 60 con la Carrera 28,
// corrido 12 m hacia la carrera siguiente. Usa el índice de vías de OpenStreetMap del municipio
// (data/calles/<territorio>.json.gz, lo genera scripts/calles-osm.mjs). Todo ocurre en este equipo:
// la dirección no sale a ningún servicio. Precisión: la cuadra, no la puerta.
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '../..');
const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const TIPOS = [
  ['Calle', /^(?:(?:avenida|av|avda)\s+)?(?:calle|cll|clle|cl|cal|call|c)$/],
  ['Carrera', /^(?:(?:avenida|av|avda)\s+)?(?:carrera|cra|kra|krr|carr|kr|cr|k)$/],
  ['Diagonal', /^(?:diagonal|diag|dg)$/],
  ['Transversal', /^(?:transversal|transv|trans|trv|tv|tr)$/],
  ['Vía', /^(?:via)$/],
  ['Avenida', /^(?:avenida|avda|av)$/],
];
const RE_TIPO = /^((?:(?:avenida|avda|av)\s+)?[a-z]+)\.?\s*(?=\d)/;
// Número de vía: 60, 60B, 45A Bis, 9A 1, 8 Sur.
const RE_NUM = /^(\d{1,3})\s*([a-z](?![a-z]))?(?:\s*(bis))?(?:\s+(\d{1,2})(?![\d-]))?(?:\s+(sur|norte|este|oeste))?\s*/;
/** Vías que suelen cruzarse: las calles con las carreras (y sus diagonales y transversales). */
const CRUZA = { Calle: ['Carrera', 'Transversal'], Diagonal: ['Carrera', 'Transversal'], Carrera: ['Calle', 'Diagonal'], Transversal: ['Calle', 'Diagonal'] };

function tipoDe(palabra) {
  const p = sinTildes(palabra).replace(/\./g, '').replace(/\s+/g, ' ').trim();
  for (const [nombre, re] of TIPOS) if (re.test(p)) return nombre;
  return null;
}

function leerVia(s, { segundoNumero = true } = {}) {
  const m = s.match(RE_NUM);
  if (!m) return null;
  // «Calle 60 28 12» (sin #): el segundo número es el cruce, no parte del nombre de la vía.
  const n2 = segundoNumero ? m[4] ?? '' : '';
  const usado = segundoNumero || !m[4] ? m[0] : s.match(/^(\d{1,3})\s*([a-z](?![a-z]))?(?:\s*(bis))?\s*/)[0];
  return { numero: Number(m[1]), letra: (m[2] ?? '').toUpperCase(), bis: !!m[3], n2, sur: segundoNumero || !m[4] ? m[5] ?? '' : '', resto: s.slice(usado.length) };
}

const clave = (tipo, v) => `${tipo}|${v.numero}${v.letra}|${v.bis ? 'b' : ''}|${v.n2}|${v.sur}`;
const nombreVia = (tipo, v) => `${tipo} ${v.numero}${v.letra}${v.bis ? ' Bis' : ''}${v.n2 ? ` ${v.n2}` : ''}${v.sur ? ` ${v.sur[0].toUpperCase()}${v.sur.slice(1)}` : ''}`;

/**
 * «Cl. 60 No 28 - 12», «cra 43 con calle 84», «Calle 72 # 46-30, Barranquilla» →
 * { tipo, via, cruce: { tipo?, ... } | null, placa, texto }. null si no es una dirección con nomenclatura.
 */
export function interpretarDireccion(entrada) {
  let s = sinTildes(entrada).slice(0, 160);
  s = s.replace(/\b(barranquilla|atlantico|colombia|barrio\s+[a-z ]+)\b/g, ' ')
    .replace(/\bno\.?(?=[\s\d#])|\bnum(?:ero)?\b\.?|\bnro\b\.?|n[°º]\.?/g, ' # ')
    .replace(/\b(?:con|esquina|esq|x|y)\b/g, ' # ')
    .replace(/[.,;]/g, ' ').replace(/\s*#\s*(#\s*)*/g, ' # ').replace(/\s+/g, ' ').trim();
  const mt = s.match(RE_TIPO);
  if (!mt) return null;
  const tipo = tipoDe(mt[1]);
  if (!tipo) return null;
  const tras = s.slice(mt[0].length);
  const conSeparador = /#|-/.test(tras);
  const via = leerVia(tras, { segundoNumero: conSeparador && /^\d{1,3}\s*[a-z]?(?:\s*bis)?\s+\d{1,2}\s+(?:sur\s+)?#/.test(tras) });
  if (!via) return null;
  let resto = via.resto.replace(/^[#\s-]+/, '');
  let cruce = null, placa = null;
  if (resto) {
    let tipoCruce = null;
    const mc = resto.match(RE_TIPO);
    if (mc && tipoDe(mc[1])) { tipoCruce = tipoDe(mc[1]); resto = resto.slice(mc[0].length); }
    const c = leerVia(resto, { segundoNumero: false });
    if (c) {
      cruce = { tipo: tipoCruce, numero: c.numero, letra: c.letra, bis: c.bis, n2: '', sur: c.sur };
      const mp = c.resto.match(/^[\s-]*(\d{1,3})\b/);
      if (mp) placa = Number(mp[1]);
    }
  }
  const texto = `${nombreVia(tipo, via)}${cruce ? ` # ${cruce.numero}${cruce.letra}${cruce.bis ? ' Bis' : ''}${placa != null ? `-${placa}` : ''}` : ''}`;
  return { tipo, via: { numero: via.numero, letra: via.letra, bis: via.bis, n2: via.n2, sur: via.sur }, cruce, placa, texto };
}

// ---------- Geometría plana en metros alrededor del municipio ----------
const K_LAT = 110_574;
function proyeccion(lat0) {
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  return { aXY: ([lon, lat]) => [lon * kx, lat * K_LAT], aLonLat: ([x, y]) => [x / kx, y / K_LAT] };
}

/** Puntos más cercanos entre dos segmentos (en metros). */
function entreSegmentos(a, b, c, d) {
  const ux = b[0] - a[0], uy = b[1] - a[1], vx = d[0] - c[0], vy = d[1] - c[1], wx = a[0] - c[0], wy = a[1] - c[1];
  const A = ux * ux + uy * uy, B = ux * vx + uy * vy, C = vx * vx + vy * vy, D = ux * wx + uy * wy, E = vx * wx + vy * wy;
  const den = A * C - B * B;
  let s = den > 1e-9 ? (B * E - C * D) / den : 0;
  s = Math.min(1, Math.max(0, s));
  let t = C > 1e-9 ? (B * s + E) / C : 0;
  if (t < 0) { t = 0; s = A > 1e-9 ? Math.min(1, Math.max(0, -D / A)) : 0; }
  else if (t > 1) { t = 1; s = A > 1e-9 ? Math.min(1, Math.max(0, (B - D) / A)) : 0; }
  const p = [a[0] + s * ux, a[1] + s * uy], q = [c[0] + t * vx, c[1] + t * vy];
  return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), p: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] };
}

const TOLERANCIA_M = 30;   // dos vías «se cruzan» si pasan a menos de esto (calzadas separadas, glorietas)
const GRUPO_M = 150;       // cruces a menos de esto son el mismo cruce

function cruces(m, c) {
  if (m.caja[0] - TOLERANCIA_M > c.caja[2] || c.caja[0] - TOLERANCIA_M > m.caja[2] || m.caja[1] - TOLERANCIA_M > c.caja[3] || c.caja[1] - TOLERANCIA_M > m.caja[3]) return [];
  const puntos = [];
  for (const la of m.xy) for (let i = 1; i < la.length; i++) {
    for (const lb of c.xy) for (let j = 1; j < lb.length; j++) {
      const r = entreSegmentos(la[i - 1], la[i], lb[j - 1], lb[j]);
      if (r.d <= TOLERANCIA_M) puntos.push(r);
    }
  }
  // Agrupa los toques cercanos (calzadas dobles) y deja el centro del grupo con más toques.
  const grupos = [];
  for (const r of puntos.sort((a, b) => a.d - b.d)) {
    const g = grupos.find((x) => Math.hypot(x.p[0] - r.p[0], x.p[1] - r.p[1]) <= GRUPO_M);
    if (g) { g.n++; g.sx += r.p[0]; g.sy += r.p[1]; } else grupos.push({ p: r.p, n: 1, sx: r.p[0], sy: r.p[1] });
  }
  return grupos.sort((a, b) => b.n - a.n).map((g) => [g.sx / g.n, g.sy / g.n]);
}

const valor = (v) => v.numero + (v.letra ? (v.letra.charCodeAt(0) - 64) / 30 : 0) + (v.bis ? 0.01 : 0);

/** Índice en memoria a partir del archivo de vías. */
export function crearIndice(archivo) {
  const lat0 = archivo.vias[0]?.l[0]?.[0]?.[1] ?? 11;
  const pr = proyeccion(lat0);
  const porClave = new Map(), porNumero = new Map(), porNombre = new Map(), todas = [];
  for (const v of archivo.vias) {
    const xy = v.l.map((linea) => linea.map(pr.aXY));
    const caja = [Infinity, Infinity, -Infinity, -Infinity];
    for (const l of xy) for (const [x, y] of l) { caja[0] = Math.min(caja[0], x); caja[1] = Math.min(caja[1], y); caja[2] = Math.max(caja[2], x); caja[3] = Math.max(caja[3], y); }
    const via = { nombre: v.n, xy, caja, tipo: null, id: null };
    todas.push(via);
    for (const nombre of [v.n, ...(v.a ?? [])]) {
      const t = sinTildes(nombre).replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
      if (!porNombre.has(t)) porNombre.set(t, via);
      const mt = t.match(RE_TIPO);
      const tipo = mt && tipoDe(mt[1]);
      const id = tipo && leerVia(t.slice(mt[0].length));
      if (!id || id.resto.trim()) continue;
      if (!via.tipo) { via.tipo = tipo; via.id = id; }
      const k = clave(tipo, id);
      if (!porClave.has(k)) porClave.set(k, via);
      const kn = `${tipo}|${id.numero}`;
      if (!porNumero.has(kn)) porNumero.set(kn, []);
      if (!porNumero.get(kn).includes(via)) porNumero.get(kn).push(via);
    }
  }
  const cacheCruces = new Map();
  /** Todos los cruces numerados de una vía, ordenados por número: sirven para interpolar y correr la placa. */
  function crucesDe(m) {
    if (cacheCruces.has(m)) return cacheCruces.get(m);
    const tipos = CRUZA[m.tipo] ?? ['Calle', 'Carrera', 'Diagonal', 'Transversal'];
    const out = [];
    for (const c of todas) {
      if (c === m || !c.tipo || !tipos.includes(c.tipo) || c.id.n2 || c.id.sur !== (m.id?.sur ?? '')) continue;
      const p = cruces(m, c)[0];
      if (p) out.push({ v: valor(c.id), p, via: c });
    }
    out.sort((a, b) => a.v - b.v);
    cacheCruces.set(m, out);
    return out;
  }

  /**
   * Ubica una dirección interpretada. Devuelve
   *   { estado: 'ubicada', lon, lat, precision: 'cuadra' | 'cruce_cercano', etiqueta }
   *   { estado: 'falta_cruce', via } si solo se nombró la vía, o { estado: 'sin_via' | 'sin_cruce', via? }.
   */
  function ubicar(d) {
    const m = porClave.get(clave(d.tipo, d.via))
      ?? (!d.via.sur ? null : porClave.get(clave(d.tipo, { ...d.via, sur: '' })))
      ?? (d.via.bis ? porClave.get(clave(d.tipo, { ...d.via, bis: false })) : null);
    if (!m) return { estado: 'sin_via', via: nombreVia(d.tipo, d.via) };
    if (!d.cruce) return { estado: 'falta_cruce', via: m.nombre };
    const tipos = d.cruce.tipo ? [d.cruce.tipo] : CRUZA[m.tipo] ?? ['Calle', 'Carrera', 'Diagonal', 'Transversal'];
    const candidatas = tipos.flatMap((t) => porNumero.get(`${t}|${d.cruce.numero}`) ?? [])
      .filter((c) => c !== m && !c.id.n2)
      .sort((a, b) => Number(b.id.letra === d.cruce.letra && b.id.sur === (d.cruce.sur || m.id.sur)) - Number(a.id.letra === d.cruce.letra && a.id.sur === (d.cruce.sur || m.id.sur)));
    const exactas = candidatas.filter((c) => c.id.letra === d.cruce.letra);
    let punto = null, con = null, precision = 'cuadra';
    for (const c of exactas) { const p = cruces(m, c)[0]; if (p) { punto = p; con = c; break; } }
    const lista = crucesDe(m);
    if (!punto && lista.length) {
      // El cruce pedido no existe o no toca la vía: se interpola entre los cruces vecinos por número.
      const v = valor(d.cruce);
      const menor = lista.filter((x) => x.v <= v).at(-1), mayor = lista.find((x) => x.v > v);
      if (menor && mayor && mayor.v - menor.v <= 4) {
        const k = (v - menor.v) / (mayor.v - menor.v);
        punto = [menor.p[0] + k * (mayor.p[0] - menor.p[0]), menor.p[1] + k * (mayor.p[1] - menor.p[1])];
        con = k < 0.5 ? menor.via : mayor.via; precision = 'cruce_cercano';
      } else {
        const cerca = [menor, mayor].filter(Boolean).sort((a, b) => Math.abs(a.v - v) - Math.abs(b.v - v))[0];
        if (cerca && Math.abs(cerca.v - v) <= 3) { punto = cerca.p; con = cerca.via; precision = 'cruce_cercano'; }
      }
    }
    if (!punto) return { estado: 'sin_cruce', via: m.nombre };
    // La placa son los metros desde el cruce hacia la vía siguiente (numeración creciente).
    if (precision === 'cuadra' && d.placa) {
      const v = valor(con.id);
      const sig = lista.find((x) => x.v > v + 0.001 && Math.hypot(x.p[0] - punto[0], x.p[1] - punto[1]) > 15);
      if (sig) {
        const dist = Math.hypot(sig.p[0] - punto[0], sig.p[1] - punto[1]);
        const k = Math.min(d.placa, dist * 0.9) / dist;
        if (dist < 400) punto = [punto[0] + k * (sig.p[0] - punto[0]), punto[1] + k * (sig.p[1] - punto[1])];
      }
    }
    const [lon, lat] = pr.aLonLat(punto);
    return { estado: 'ubicada', lon: +lon.toFixed(5), lat: +lat.toFixed(5), precision, etiqueta: `${m.nombre} con ${con.nombre}` };
  }

  return { ubicar, vias: todas.length, numeradas: porClave.size, fecha_osm: archivo.fecha_osm ?? null, generado: archivo.generado ?? null, licencia: archivo.licencia ?? 'ODbL' };
}

const cache = new Map();
/** Carga (una vez) el índice del territorio. null si no existe el archivo: el geocodificador sigue con las otras capas. */
export async function indiceCalles(territorio = process.env.TERRITORIO || 'barranquilla') {
  if (!cache.has(territorio)) {
    cache.set(territorio, (async () => {
      const archivo = process.env.CALLES_ARCHIVO || path.join(ROOT, 'data', 'calles', `${territorio}.json.gz`);
      try {
        const bruto = await fs.readFile(archivo);
        const json = JSON.parse((archivo.endsWith('.gz') ? zlib.gunzipSync(bruto) : bruto).toString('utf8'));
        return crearIndice(json);
      } catch (e) {
        if (e.code !== 'ENOENT') console.warn('[geo] No se pudo leer el índice de calles:', e.message);
        return null;
      }
    })());
  }
  return cache.get(territorio);
}
