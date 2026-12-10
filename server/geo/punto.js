// ¿Qué tan expuesto está un punto del mapa? Compara la coordenada con los polígonos de amenaza del territorio
// (franja alta y franja media), los cauces y los barrios. Es geometría pura: no usa ni devuelve datos de
// viviendas u hogares. El punto lo da quien consulta (su dirección, un toque en el mapa o su GPS).
const K_LAT = 110_574;

/** A menos de esta distancia de una zona de amenaza, el punto se considera «cerca». */
export const CERCA_M = 250;
/** Más lejos que esto, el barrio más cercano de los datos ya no se toma como «su barrio». */
export const BARRIO_MAX_M = 1500;

const cache = new WeakMap();

function preparar(datos) {
  if (cache.has(datos)) return cache.get(datos);
  const feats = datos.zonas?.features ?? [];
  const lat0 = feats.find((f) => f.geometry?.type === 'Polygon')?.geometry.coordinates[0][0][1] ?? 11;
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const xy = ([lon, lat]) => [lon * kx, lat * K_LAT];
  const zonas = [], cauces = [];
  for (const f of feats) {
    const p = f.properties ?? {}, g = f.geometry;
    if (p.elemento === 'zona' && (g?.type === 'Polygon' || g?.type === 'MultiPolygon')) {
      const poligonos = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((pol) => pol.map((anillo) => anillo.map(xy)));
      zonas.push({ id_zona: p.id_zona, nombre_zona: p.nombre_zona, tipo_amenaza: p.tipo_amenaza, nivel_amenaza: p.nivel_amenaza, localidad: p.localidad, poligonos });
    } else if (p.elemento === 'cauce' && g?.type === 'LineString') cauces.push(g.coordinates.map(xy));
  }
  // Centro de cada barrio (promedio de sus viviendas): un dato agregado, nunca la posición de una casa.
  const suma = new Map();
  for (const x of datos.inmuebles ?? []) {
    if (!Number.isFinite(x.lon) || !Number.isFinite(x.lat)) continue;
    const s = suma.get(x.barrio) ?? { n: 0, lon: 0, lat: 0, localidad: x.localidad };
    s.n++; s.lon += x.lon; s.lat += x.lat; suma.set(x.barrio, s);
  }
  const barrios = [...suma].filter(([, s]) => s.n >= 5).map(([nombre, s]) => ({ nombre, localidad: s.localidad, c: xy([s.lon / s.n, s.lat / s.n]) }));
  const caja = datos.calidad?.caja_municipio ?? null;
  const out = { xy, zonas, cauces, barrios, caja };
  cache.set(datos, out);
  return out;
}

function dentroAnillo(p, anillo) {
  let d = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const a = anillo[i], b = anillo[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) d = !d;
  }
  return d;
}
const dentroPoligono = (p, pol) => dentroAnillo(p, pol[0]) && !pol.slice(1).some((hueco) => dentroAnillo(p, hueco));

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

/** ¿La coordenada cae dentro de la caja del municipio? (para rechazar puntos de otra ciudad) */
export function enMunicipio(datos, lon, lat) {
  const { caja } = preparar(datos);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return false;
  return !caja || (lon >= caja[0] && lon <= caja[2] && lat >= caja[1] && lat <= caja[3]);
}

/**
 * Exposición de un punto:
 *   dentro_alta | dentro_media → cae dentro de un polígono de amenaza (se queda con la franja más alta)
 *   cerca                      → a CERCA_M o menos del borde de una zona
 *   fuera                      → lejos de las zonas de amenaza de los datos
 * Devuelve también la zona (la que lo contiene o la más cercana), la distancia al borde y al cauce más cercano,
 * y el barrio de los datos más cercano.
 */
export function evaluarPunto(datos, lon, lat) {
  const g = preparar(datos);
  const p = g.xy([lon, lat]);
  let dentro = null, cerca = null;
  for (const z of g.zonas) {
    if (z.poligonos.some((pol) => dentroPoligono(p, pol))) {
      if (!dentro || (z.nivel_amenaza === 'alta' && dentro.nivel_amenaza !== 'alta')) dentro = z;
      continue;
    }
    let d = Infinity;
    for (const pol of z.poligonos) for (const anillo of pol) d = Math.min(d, aLinea(p, anillo));
    if (!cerca || d < cerca.d) cerca = { z, d };
  }
  let cauce = Infinity;
  for (const l of g.cauces) cauce = Math.min(cauce, aLinea(p, l));
  let barrio = null;
  for (const b of g.barrios) {
    const d = Math.hypot(p[0] - b.c[0], p[1] - b.c[1]);
    if (!barrio || d < barrio.distancia_m) barrio = { nombre: b.nombre, localidad: b.localidad, distancia_m: d };
  }
  const zona = dentro ?? cerca?.z ?? null;
  const distancia = dentro ? 0 : cerca ? Math.round(cerca.d) : null;
  const exposicion = dentro ? (dentro.nivel_amenaza === 'alta' ? 'dentro_alta' : 'dentro_media') : distancia != null && distancia <= CERCA_M ? 'cerca' : 'fuera';
  return {
    exposicion,
    zona: zona ? { id_zona: zona.id_zona, nombre_zona: zona.nombre_zona, tipo_amenaza: zona.tipo_amenaza, localidad: zona.localidad ?? null, franja: dentro ? dentro.nivel_amenaza : null, distancia_m: distancia } : null,
    cauce_m: Number.isFinite(cauce) ? Math.round(cauce) : null,
    barrio_cercano: barrio ? { nombre: barrio.nombre, localidad: barrio.localidad, distancia_m: Math.round(barrio.distancia_m) } : null,
  };
}

/** Distancia en metros de un punto al centro del barrio nombrado (null si el barrio no tiene centro). */
export function distanciaABarrio(datos, lon, lat, nombre) {
  const g = preparar(datos);
  const b = g.barrios.find((x) => x.nombre === nombre);
  if (!b) return null;
  const p = g.xy([lon, lat]);
  return Math.round(Math.hypot(p[0] - b.c[0], p[1] - b.c[1]));
}
