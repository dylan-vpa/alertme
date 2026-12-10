// Descarga capas abiertas reales de Barranquilla y las deja en web/public/abiertos como GeoJSON liviano.
// Cada elemento queda con «nombre» y «detalle» (lo que muestra el mapa al hacer clic) y, si aplica, «clase» (para el color).
// Uso: node scripts/datos-barranquilla.mjs      Fuentes y licencias: docs/datos-abiertos-barranquilla.md
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const ALCALDIA = 'https://services3.arcgis.com/oGYAc07w6wsvgUYr/arcgis/rest/services';
const POT = `${ALCALDIA}/Mapa_Capas_POT_WFL1/FeatureServer`;
const destino = path.resolve(import.meta.dirname, '../web/public/abiertos');
await mkdir(destino, { recursive: true });

const txt = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v));
const titulo = (s) => txt(s).toLowerCase().replace(/(^|[\s(-])([a-záéíóúñ])/g, (_, a, b) => a + b.toUpperCase());
const clave = (s) => txt(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const redondear = (c) => (typeof c[0] === 'number' ? [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5] : c.map(redondear));
// Quita vértices repetidos tras redondear (aligera sin cambiar la forma a la vista).
const sinRepetidos = (c) => (typeof c[0]?.[0] === 'number' ? c.filter((p, i) => i === 0 || p[0] !== c[i - 1][0] || p[1] !== c[i - 1][1]) : c.map(sinRepetidos));

async function arcgis(url, campos = '*') {
  const todo = [];
  for (let desde = 0; ; desde += 1000) {
    const q = new URLSearchParams({ where: '1=1', outFields: campos, outSR: '4326', f: 'geojson', resultOffset: String(desde), resultRecordCount: '1000' });
    const r = await fetch(`${url}/query?${q}`);
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    const lote = (await r.json()).features ?? [];
    todo.push(...lote);
    if (lote.length < 1000) break;
  }
  return todo.filter((f) => f.geometry);
}
async function guardar(archivo, features) {
  const limpio = features.map((f) => ({ type: 'Feature', properties: f.properties, geometry: { type: f.geometry.type, coordinates: sinRepetidos(redondear(f.geometry.coordinates)) } }));
  const texto = JSON.stringify({ type: 'FeatureCollection', features: limpio });
  await writeFile(path.join(destino, archivo), texto);
  console.log(archivo.padEnd(34), String(limpio.length).padStart(5), 'elementos', (texto.length / 1024).toFixed(0).padStart(6), 'KB');
}

// 1. Arroyos (Alcaldía).
const ESTADO = { CANALIZADO: 'canalizado', VIACANAL: 'canalizado', CANALETA: 'canalizado', 'CANALIZADO-NATURAL': 'canalizado', 'EN EJECUCION': 'en obra', 'NO CANALIZADO': 'sin canalizar' };
await guardar('arroyos-barranquilla.geojson', (await arcgis(`${ALCALDIA}/Arroyos/FeatureServer/1`)).map((f) => {
  const p = f.properties, estado = ESTADO[txt(p.TIPO_ESTAD)] ?? 'sin dato';
  return { ...f, properties: {
    nombre: txt(p.NOMBRE).replace(/_\d+$/, '') || 'Arroyo sin nombre', clase: estado, codigo: txt(p.CODIGO), longitud_m: p.LONGIT_M,
    detalle: [`Estado: ${estado}`, txt(p.CUENCA) && `Cuenca ${txt(p.CUENCA)}`, txt(p.SECCION) && `Sección ${txt(p.SECCION)} m`].filter(Boolean).join(' · '),
  } };
}));

// 2. Barrios del POT (Alcaldía; en datos.gov.co con CC BY-SA 4.0), con su plan comunitario de gestión del riesgo si existe.
const planes = await (await fetch('https://www.datos.gov.co/resource/9hmq-wa9y.json?$limit=500')).json();
const linea = (s) => txt(s).replace(/\s*\n\s*-?\s*/g, '; ').replace(/^[´-]+\s*/, '');
// Los planes nombran el barrio como «BARRIO LA LUZ» o «… - SECTOR FERRY»: se deja solo el nombre para enlazarlo con el polígono.
const planPorBarrio = new Map(planes.map((p) => [clave(txt(p.barrio).replace(/^BARRIO\s+/i, '').replace(/\s+-\s+SECTOR.*$/i, '')), p]));
let conPlan = 0;
await guardar('barrios-barranquilla.geojson', (await arcgis(`${POT}/0`)).map((f) => {
  const p = f.properties, plan = planPorBarrio.get(clave(p.NOMBRE));
  if (plan) conPlan += 1;
  return { ...f, properties: {
    nombre: titulo(p.NOMBRE) || 'Área sin nombre en el POT', localidad: txt(p.LOCALIDAD), clase: plan ? 'con plan' : 'sin plan',
    detalle: [`Localidad ${txt(p.LOCALIDAD)}`, p.AREA_HAS && `${p.AREA_HAS} ha`].filter(Boolean).join(' · '),
    ...(plan ? { plan_encuentro: linea(plan.puntos_de_encuentro), plan_rutas: linea(plan.rutas_de_evacuaci_n), plan_fenomenos: linea(plan.fenomeno_natural), plan_fecha: linea(plan.fecha_de_elaboraci_n) } : {}),
  } };
}));
console.log(`  planes comunitarios: ${planes.length} publicados, ${conPlan} barrios enlazados`);
await writeFile(path.join(destino, 'planes-comunitarios-barranquilla.json'), JSON.stringify(planes.map((p) => ({
  barrio: titulo(p.barrio), localidad: titulo(p.localidad), documento: txt(p.titulo_del_documento), fecha: linea(p.fecha_de_elaboraci_n),
  fenomenos_naturales: linea(p.fenomeno_natural), puntos_de_encuentro: linea(p.puntos_de_encuentro), rutas_de_evacuacion: linea(p.rutas_de_evacuaci_n),
  acciones: linea(p.acciones_para_la_reduccion),
}))));

// 3. Sectores (Secretaría de Salud, vía github.com/panchicore/barranquilla_geojson, MIT). Solo barrio, localidad y sector:
//    el archivo original trae conteos de salud por sector, que no se copian.
const salud = await (await fetch('https://raw.githubusercontent.com/panchicore/barranquilla_geojson/HEAD/BAQ_Neighborhood_Blocks')).json();
await guardar('sectores-barranquilla.geojson', salud.features.filter((f) => f.geometry).map((f) => ({ ...f, properties: {
  nombre: `${titulo(f.properties.BARRIO)}, sector ${txt(f.properties.SECTOR)}`, detalle: `Localidad ${titulo(f.properties.LOCALIDAD)}`,
} })));

// 4. Suelo de protección y zonas de manejo de cuencas (POT y POMCA 2007).
const proteccion = [
  ...(await arcgis(`${POT}/14`)).map((f) => ({ ...f, properties: { nombre: 'Suelo de protección (POT)', clase: 'proteccion', detalle: f.properties.AREA_HAS ? `${f.properties.AREA_HAS} ha` : '' } })),
  ...(await arcgis(`${POT}/31`)).map((f) => ({ ...f, properties: { nombre: 'Cuenca Mallorquín: zona de manejo (POMCA 2007)', clase: 'cuenca', detalle: [txt(f.properties.SIM_ZONFIN) && `Zona ${txt(f.properties.SIM_ZONFIN)}`, f.properties.AREA_HAS && `${Math.round(f.properties.AREA_HAS)} ha`].filter(Boolean).join(' · ') } })),
];
await guardar('proteccion-barranquilla.geojson', proteccion);

// 5. Perímetro urbano y clases de suelo (POT).
await guardar('perimetro-barranquilla.geojson', (await arcgis(`${POT}/2`)).map((f) => ({ ...f, properties: { nombre: txt(f.properties.TIPO) || 'Perímetro', detalle: f.properties.AREA_KM2 ? `${f.properties.AREA_KM2} km²` : '' } })));

// 6. Ciénagas y cuerpos de agua (POT), recortados al entorno de la ciudad.
const cerca = (c) => { const p = typeof c[0] === 'number' ? c : typeof c[0][0] === 'number' ? c[0] : c[0][0][0] !== undefined && typeof c[0][0][0] === 'number' ? c[0][0] : c[0][0][0]; return p[0] > -75.0 && p[0] < -74.7 && p[1] > 10.85 && p[1] < 11.12; };
await guardar('cienagas-barranquilla.geojson', (await arcgis(`${POT}/46`)).filter((f) => cerca(f.geometry.coordinates)).map((f) => ({ ...f, properties: { nombre: txt(f.properties.NOMBRE_GEO) || 'Ciénaga o cuerpo de agua', detalle: '' } })));
