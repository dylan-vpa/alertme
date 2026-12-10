// Contraste de la muestra con la geografía real del municipio (capas abiertas ya descargadas en el repo).
//
// La muestra del reto es sintética: sus barrios, localidades y direcciones son inventados y solo las
// coordenadas caen en Barranquilla. Este paso NO corrige ni excluye nada y NO toca el modelo ni el registro
// de calidad (las cifras de confiabilidad no cambian): solo dice, punto por punto, qué hay de verdad en ese
// sitio y qué no cuadra. Sirve para saber cuánto de la muestra se puede leer como un lugar real.
//
// Reglas (todas «marcado»):
//   en_cuerpo_de_agua     el punto cae dentro de una ciénaga o cuerpo de agua del POT
//   fuera_del_distrito    el punto no cae en el perímetro del Distrito (urbano, expansión ni rural) ni en el agua;
//                         con la capa de municipios del DANE manda el límite municipal y se dice en qué municipio cae
//   fuera_del_perimetro_pot dentro del municipio según el DANE, pero fuera del perímetro del POT (borde entre capas)
//   direccion_no_cuadra   la calle o la carrera de la dirección pasa a más de DIRECCION_MAX_M del punto
//   localidad_no_cuadra   la localidad escrita no es la localidad real del punto
// Además, por zona: barrios reales que contienen sus puntos y distancia al arroyo real más cercano frente a
// distancia_cauce_m (que se midió contra los cauces inventados de zonas_amenaza.geojson).
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';

export const DIRECCION_MAX_M = 500;

export const NOMBRE_CONTRASTE = {
  en_cuerpo_de_agua: 'Punto dentro de una ciénaga o cuerpo de agua',
  fuera_del_distrito: 'Punto fuera del Distrito (límite municipal del DANE; sin esa capa, perímetro del POT)',
  fuera_del_perimetro_pot: 'Punto dentro del límite del DANE pero fuera del perímetro del POT',
  direccion_no_cuadra: `Dirección que no corresponde al punto (calle o carrera a más de ${DIRECCION_MAX_M} m)`,
  localidad_no_cuadra: 'Localidad escrita distinta de la localidad real del punto',
};

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const clave = (s) => sinTildes(s).trim().toLowerCase().replace(/\s+/g, ' ');

// ------------------------------------------------------------------ geometría (metros locales)
const K_LAT = 110_574;
function proyector(lat0) {
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  return ([lon, lat]) => [lon * kx, lat * K_LAT];
}
const dentroAnillo = ([x, y], r) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const poligonos = (g) => (g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : []);
const lineas = (g) => (g?.type === 'LineString' ? [g.coordinates] : g?.type === 'MultiLineString' ? g.coordinates : []);
const cajaDe = (anillos) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of anillos) for (const [x, y] of r) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
  return b;
};

/** Prepara una capa de polígonos: [{ props, partes: [[exterior, ...huecos]], caja }]. */
function capaPoligonos(fc) {
  return (fc?.features ?? []).flatMap((f) => {
    const partes = poligonos(f.geometry);
    return partes.length ? [{ props: f.properties ?? {}, partes, caja: cajaDe(partes.map((p) => p[0])) }] : [];
  });
}
const contiene = (capa, p) => capa.find(({ partes, caja }) => p[0] >= caja[0] && p[0] <= caja[2] && p[1] >= caja[1] && p[1] <= caja[3] &&
  partes.some(([ext, ...huecos]) => dentroAnillo(p, ext) && !huecos.some((h) => dentroAnillo(p, h))));

function distanciaALineas(xy, ls, p) {
  const P = xy(p);
  let m = Infinity;
  for (const l of ls) for (let i = 1; i < l.length; i++) {
    const A = xy(l[i - 1]), B = xy(l[i]);
    const dx = B[0] - A[0], dy = B[1] - A[1];
    const t = Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / (dx * dx + dy * dy || 1)));
    m = Math.min(m, Math.hypot(P[0] - A[0] - t * dx, P[1] - A[1] - t * dy));
  }
  return m;
}

const mediana = (xs) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return null;
  const k = s.length >> 1;
  return Math.round(s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2);
};

// ------------------------------------------------------------------ direcciones
const TIPOS_VIA = { calle: 'Calle', cl: 'Calle', carrera: 'Carrera', cra: 'Carrera', kr: 'Carrera', cr: 'Carrera', diagonal: 'Diagonal', transversal: 'Transversal' };
const CRUCE = { Calle: 'Carrera', Carrera: 'Calle', Diagonal: 'Carrera', Transversal: 'Calle' };

/** «Calle 60 # 28-12» → { via: 'Calle 60', cruce: 'Carrera 28' }. null si no se entiende. */
export function leerDireccion(txt) {
  const m = String(txt ?? '').trim().match(/^([A-Za-zÁÉÍÓÚáéíóú.]+)\.?\s+(\d+[A-Za-z]?)\s*(?:#|No\.?|N°)\s*(\d+[A-Za-z]?)\s*-\s*\d+/i);
  if (!m) return null;
  const tipo = TIPOS_VIA[clave(m[1]).replace(/\.$/, '')];
  if (!tipo) return null;
  return { via: `${tipo} ${m[2].toUpperCase()}`, cruce: `${CRUCE[tipo]} ${m[3].toUpperCase()}` };
}

// ------------------------------------------------------------------ carga de capas
/**
 * Lee las capas que indica territorios/<id>.json → "capas_contraste" (rutas relativas a la raíz del repo).
 * Devuelve null si el territorio no las declara o falta algún archivo: el contraste es opcional.
 */
export async function leerCapasContraste(conf, raiz) {
  if (!conf) return null;
  const leer = async (rel) => {
    if (!rel) return null;
    const buf = await fs.readFile(path.resolve(raiz, rel));
    return JSON.parse((rel.endsWith('.gz') ? await promisify(zlib.gunzip)(buf) : buf).toString('utf8'));
  };
  try {
    const [barrios, sectores, perimetro, agua, arroyos, calles, municipios] = await Promise.all(
      [conf.barrios, conf.sectores, conf.perimetro, conf.cuerpos_de_agua, conf.arroyos, conf.calles, conf.municipios].map(leer));
    return { barrios, sectores, perimetro, agua, arroyos, calles, municipios, municipio_propio: conf.municipio_propio ?? null, fuentes: conf.fuentes ?? [] };
  } catch (e) {
    return { error: `No se pudieron leer las capas de contraste: ${e.message}` };
  }
}

// ------------------------------------------------------------------ contraste
/**
 * @param {{ inmuebles: object[], eventos?: object[], estaciones?: object[] }} d  datos ya validados
 *        (inmuebles con lat/lon numéricos; eventos y estaciones con latitud/longitud como en el CSV)
 * @param {object} capas  resultado de leerCapasContraste
 * @param {{ direcciones?: Map<string,string> }} op  id_inmueble → direccion_aprox (la salida limpia no la trae)
 */
export function contrastarConTerritorio(d, capas, { direcciones = new Map() } = {}) {
  if (!capas || capas.error) return capas?.error ? { error: capas.error } : null;
  const barrios = capaPoligonos(capas.barrios), sectores = capaPoligonos(capas.sectores);
  const perimetro = capaPoligonos(capas.perimetro), agua = capaPoligonos(capas.agua), municipios = capaPoligonos(capas.municipios);
  const lat0 = d.inmuebles.find((x) => Number.isFinite(x.lat))?.lat ?? 11;
  const xy = proyector(lat0);
  const arroyos = (capas.arroyos?.features ?? []).flatMap((f) => lineas(f.geometry));
  const vias = new Map();
  for (const v of capas.calles?.vias ?? []) vias.set(clave(v.n), v.l);
  const distVia = (nombre, p) => { const l = vias.get(clave(nombre)); return l ? distanciaALineas(xy, l, p) : null; };

  const casos = [];
  const marca = (tabla, id, regla, detalle) => casos.push({ tabla, id_registro: id, regla, accion: 'marcado', detalle });
  // Municipio (DANE) de un punto fuera del perímetro: nombre legible y frase para el detalle.
  const nombreMun = (m) => (m ? m.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()).replace(/\s(De|La)\s/g, (c) => c.toLowerCase()) : m);
  const donde = (L) => (L.municipio === undefined ? '' : L.municipio == null ? ' (fuera del Atlántico o en el mar según el DANE)' : `: cae en ${nombreMun(L.municipio)}`);
  const contarMun = (m, L) => { const k = L.municipio === undefined ? null : nombreMun(L.municipio) ?? 'fuera del Atlántico'; if (k) m.set(k, (m.get(k) ?? 0) + 1); };
  const fueraPorMunicipio = new Map();
  const lugar = (p) => {
    const b = contiene(barrios, p), s = contiene(sectores, p), a = contiene(agua, p);
    const L = {
      barrio: b?.props.nombre ?? null, localidad: b?.props.localidad ?? null, sector: s?.props.nombre ?? null,
      agua: a ? a.props.nombre ?? 'cuerpo de agua' : null,
      // Las ciénagas quedan por fuera del perímetro del POT: un punto en el agua se marca solo como «en el agua».
      enPerimetro: Boolean(a) || !perimetro.length || Boolean(contiene(perimetro, p)),
      municipio: municipios.length ? contiene(municipios, p)?.props.nombre ?? null : undefined,
    };
    // Con el límite municipal del DANE manda el municipio; sin él, el perímetro del POT.
    L.enDistrito = L.municipio === undefined || !capas.municipio_propio ? L.enPerimetro : Boolean(a) || clave(L.municipio ?? '') === clave(capas.municipio_propio);
    return L;
  };

  const zonas = new Map();
  const porBarrio = new Map();
  const r = { inmuebles: 0, con_barrio_real: 0, con_sector_real: 0, barrio_coincide: 0, localidad_coincide: 0, en_cuerpo_de_agua: 0, fuera_del_distrito: 0, fuera_del_perimetro_pot: 0, direccion_evaluada: 0, direccion_no_cuadra: 0 };
  for (const x of d.inmuebles) {
    if (!Number.isFinite(x.lat) || !Number.isFinite(x.lon)) continue;
    const p = [x.lon, x.lat];
    const L = lugar(p);
    r.inmuebles++;
    const z = zonas.get(x.id_zona) ?? zonas.set(x.id_zona, { id_zona: x.id_zona, tipo_amenaza: x.tipo_amenaza, inmuebles: 0, en_cuerpo_de_agua: 0, fuera_del_distrito: 0, fuera_del_perimetro_pot: 0, direccion_no_cuadra: 0, localidad_no_cuadra: 0, barrios: new Map(), municipios: new Map(), arroyo: [], cauce: [] }).get(x.id_zona);
    z.inmuebles++;
    if (L.barrio) { r.con_barrio_real++; z.barrios.set(L.barrio, (z.barrios.get(L.barrio) ?? 0) + 1); }
    if (L.sector) r.con_sector_real++;
    if (L.barrio && clave(L.barrio) === clave(x.barrio)) r.barrio_coincide++;
    const pb = porBarrio.get(x.barrio) ?? porBarrio.set(x.barrio, { barrio_muestra: x.barrio, inmuebles: 0, reales: new Map() }).get(x.barrio);
    pb.inmuebles++;
    const nombreReal = L.barrio ?? (L.agua ? `(${L.agua})` : L.enDistrito ? '(sin barrio en el POT)' : '(fuera del Distrito)');
    pb.reales.set(nombreReal, (pb.reales.get(nombreReal) ?? 0) + 1);

    if (L.localidad) {
      const escrita = clave(x.localidad).replace(/^localidad\s+/, '');
      if (escrita && clave(L.localidad).includes(escrita.slice(0, 6))) r.localidad_coincide++;
      else { z.localidad_no_cuadra++; marca('inmuebles', x.id_inmueble, 'localidad_no_cuadra', `dice "${x.localidad}"; el punto está en la localidad ${L.localidad} (barrio ${L.barrio})`); }
    }
    if (L.agua) { r.en_cuerpo_de_agua++; z.en_cuerpo_de_agua++; marca('inmuebles', x.id_inmueble, 'en_cuerpo_de_agua', `el punto cae dentro de ${L.agua}: una vivienda no puede estar ahí (palafito o coordenada mal puesta); revisar georreferenciación`); }
    if (!L.enDistrito) {
      r.fuera_del_distrito++; z.fuera_del_distrito++; contarMun(fueraPorMunicipio, L); contarMun(z.municipios, L);
      marca('inmuebles', x.id_inmueble, 'fuera_del_distrito', `el punto queda fuera del Distrito${donde(L) || ': puede ser de un municipio vecino'}`);
    } else if (!L.enPerimetro) {
      r.fuera_del_perimetro_pot++; z.fuera_del_perimetro_pot++;
      marca('inmuebles', x.id_inmueble, 'fuera_del_perimetro_pot', 'dentro del límite municipal del DANE, pero fuera del perímetro del POT (urbano, expansión y rural): borde entre capas, revisar');
    }

    const dir = leerDireccion(direcciones.get(x.id_inmueble));
    if (dir) {
      const d1 = distVia(dir.via, p), d2 = distVia(dir.cruce, p);
      if (d1 != null && d2 != null) {
        r.direccion_evaluada++;
        if (Math.max(d1, d2) > DIRECCION_MAX_M) {
          r.direccion_no_cuadra++; z.direccion_no_cuadra++;
          marca('inmuebles', x.id_inmueble, 'direccion_no_cuadra', `"${direcciones.get(x.id_inmueble)}": la ${dir.via} pasa a ${Math.round(d1)} m y la ${dir.cruce} a ${Math.round(d2)} m del punto`);
        }
      }
    }
    if (arroyos.length && x.tipo_amenaza === 'inundacion') {
      z.arroyo.push(distanciaALineas(xy, arroyos, p));
      if (Number.isFinite(x.distancia_cauce_m)) z.cauce.push(x.distancia_cauce_m);
    }
  }

  const top = (m, k = 4) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([nombre, n]) => ({ nombre, inmuebles: n }));
  const puntos = (tabla, filas, llave) => {
    const o = { total: 0, en_cuerpo_de_agua: 0, fuera_del_distrito: 0 };
    const mun = new Map();
    for (const f of filas ?? []) {
      const lat = Number(f.latitud), lon = Number(f.longitud);
      if (f.latitud === '' || f.longitud === '' || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const L = lugar([lon, lat]);
      o.total++;
      if (L.agua) { o.en_cuerpo_de_agua++; marca(tabla, f[llave], 'en_cuerpo_de_agua', `el punto cae dentro de ${L.agua}`); }
      if (!L.enDistrito) { o.fuera_del_distrito++; contarMun(mun, L); marca(tabla, f[llave], 'fuera_del_distrito', `el punto queda fuera del Distrito${donde(L)}`); }
    }
    if (mun.size) o.fuera_por_municipio = top(mun, 30);
    return o;
  };
  const eventos = puntos('eventos', d.eventos, 'id_evento');
  const estaciones = puntos('estaciones', d.estaciones, 'id_estacion');

  return {
    nota: 'Contraste con la geografía real (barrios del POT, sectores, perímetro, ciénagas, arroyos y calles de OpenStreetMap). ' +
      'Solo marca: no corrige, no excluye y no cambia el modelo ni la confiabilidad. La muestra es sintética: barrios, localidades y direcciones son inventados; las coordenadas sí caen en Barranquilla.',
    reglas: NOMBRE_CONTRASTE,
    fuentes: capas.fuentes,
    resumen: { ...r, ...(fueraPorMunicipio.size ? { fuera_por_municipio: top(fueraPorMunicipio, 30) } : {}) },
    por_zona: [...zonas.values()].map(({ barrios: b, municipios: m, arroyo, cauce, ...z }) => ({
      ...z,
      barrios_reales: top(b),
      ...(m.size ? { municipios_fuera: top(m) } : {}),
      ...(arroyo.length ? { arroyo_real_mediana_m: mediana(arroyo), distancia_cauce_dato_mediana_m: mediana(cauce) } : {}),
    })).sort((a, b) => a.id_zona.localeCompare(b.id_zona)),
    barrios: [...porBarrio.values()].map(({ reales, ...b }) => ({ ...b, barrios_reales: top(reales) })).sort((a, b) => b.inmuebles - a.inmuebles),
    eventos, estaciones,
    casos,
  };
}
