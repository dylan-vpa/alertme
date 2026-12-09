// Verifica que cargarTodo() devuelve la forma de contrato/CONTRATO.md y que no hay NaN.
//   node scripts/verificar-contrato.js
import { cargarTodo } from '../server/datos/index.js';

const d = await cargarTodo();
const errores = [];
const err = (m) => errores.length < 40 && errores.push(m);
const NIV = ['critico', 'alto', 'medio', 'bajo'];
const MED = ['reubicar', 'mitigar', 'vigilar', 'comunicar'];
const esNum = (v) => typeof v === 'number' && Number.isFinite(v);

// NaN / Infinity en cualquier lugar (salvo los datos crudos de lluvia, que son strings)
function buscarNaN(o, ruta) {
  if (typeof o === 'number' && !Number.isFinite(o)) err(`número no finito en ${ruta}`);
  else if (Array.isArray(o)) o.forEach((v, i) => buscarNaN(v, `${ruta}[${i}]`));
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) buscarNaN(v, `${ruta}.${k}`);
}
for (const k of ['inmuebles', 'plan', 'indicadores', 'modelo']) buscarNaN(d[k], k);

for (const k of ['inmuebles', 'hogares', 'zonas', 'plan', 'indicadores', 'eventos', 'estaciones', 'lluvia', 'costos', 'modelo']) if (!(k in d)) err(`falta Datos.${k}`);

const ids = new Set();
d.inmuebles.forEach((x, i) => {
  const r = `inmueble ${x.id_inmueble}`;
  if (ids.has(x.id_inmueble)) err(`${r} duplicado`); ids.add(x.id_inmueble);
  for (const k of ['id_inmueble', 'barrio', 'localidad', 'id_zona', 'tipo_ocupacion']) if (typeof x[k] !== 'string' || !x[k]) err(`${r}.${k} no es string`);
  if (!['inundacion', 'deslizamiento', 'incendio_forestal'].includes(x.tipo_amenaza)) err(`${r}.tipo_amenaza`);
  if (!['alta', 'media', 'baja'].includes(x.nivel_amenaza)) err(`${r}.nivel_amenaza`);
  for (const k of ['lat', 'lon', 'num_personas', 'menores_5', 'adultos_mayores', 'personas_discapacidad', 'anio_construccion_aprox', 'puntaje', 'posicion', 'puntaje_post']) if (!esNum(x[k])) err(`${r}.${k} no es número`);
  if (!(x.lat > 10 && x.lat < 12 && x.lon < -74 && x.lon > -76)) err(`${r} coordenadas fuera de rango ${x.lat},${x.lon}`);
  for (const k of ['material_predominante', 'estado_estructural', 'fecha_ultima_visita']) if (x[k] !== null && typeof x[k] !== 'string') err(`${r}.${k}`);
  if (x.puntaje < 0 || x.puntaje > 100 || x.puntaje_post < 0 || x.puntaje_post > 100) err(`${r} puntaje fuera de 0-100`);
  if (!NIV.includes(x.nivel) || !NIV.includes(x.nivel_post)) err(`${r} nivel`);
  if (!MED.includes(x.medida)) err(`${r}.medida`);
  if (x.posicion !== i + 1) err(`${r} posicion ${x.posicion} != ${i + 1}`);
  if (i && d.inmuebles[i - 1].puntaje < x.puntaje) err(`${r} no está ordenado por puntaje`);
  for (const k of ['amenaza', 'vuln_fisica', 'vuln_social', 'exposicion']) if (!esNum(x.componentes?.[k]) || x.componentes[k] < 0 || x.componentes[k] > 1) err(`${r}.componentes.${k}`);
  if (!Array.isArray(x.contribuciones)) err(`${r}.contribuciones`);
  else {
    for (const c of x.contribuciones) if (typeof c.variable !== 'string' || typeof c.etiqueta !== 'string' || !(typeof c.valor === 'string' || esNum(c.valor)) || !esNum(c.aporte)) err(`${r} contribución mal formada ${JSON.stringify(c)}`);
    const s = x.contribuciones.reduce((a, c) => a + c.aporte, 0);
    if (Math.abs(s - x.puntaje) > 1.5) err(`${r} contribuciones suman ${s.toFixed(1)} y el puntaje es ${x.puntaje}`);
    for (let j = 1; j < x.contribuciones.length; j++) if (x.contribuciones[j].aporte > x.contribuciones[j - 1].aporte) err(`${r} contribuciones no ordenadas`);
  }
  if (!Array.isArray(x.alertas_calidad) || x.alertas_calidad.some((a) => typeof a !== 'string')) err(`${r}.alertas_calidad`);
});

d.plan.forEach((z, i) => {
  const r = `zona ${z.id_zona}`;
  for (const k of ['id_zona', 'nombre_zona', 'tipo_amenaza', 'localidad', 'regla']) if (typeof z[k] !== 'string' || !z[k]) err(`${r}.${k}`);
  if (!Array.isArray(z.barrios)) err(`${r}.barrios`);
  if (z.orden !== i + 1) err(`${r}.orden`);
  if (!MED.includes(z.medida_principal)) err(`${r}.medida_principal`);
  for (const m of z.medidas) if (!MED.includes(m.medida) || !esNum(m.inmuebles) || !esNum(m.personas) || !esNum(m.costo_cop)) err(`${r}.medidas`);
  for (const k of ['inmuebles', 'personas', 'criticos', 'criticos_post', 'costo_total_cop']) if (!esNum(z[k])) err(`${r}.${k}`);
  for (const k of ['menores_5', 'adultos_mayores', 'discapacidad']) if (!esNum(z.personas_vulnerables_criticas?.[k])) err(`${r}.personas_vulnerables_criticas.${k}`);
  if (!(z.umbral_lluvia_mm_h === null || esNum(z.umbral_lluvia_mm_h))) err(`${r}.umbral_lluvia_mm_h`);
});

const I = d.indicadores;
for (const k of ['por_nivel', 'por_nivel_post']) for (const n of NIV) if (!esNum(I[k]?.[n]?.inmuebles) || !esNum(I[k]?.[n]?.personas)) err(`indicadores.${k}.${n}`);
for (const k of ['menores_5', 'adultos_mayores', 'discapacidad']) if (!esNum(I.criticos_vulnerables?.[k])) err(`indicadores.criticos_vulnerables.${k}`);
for (const k of ['criticos_antes', 'criticos_despues', 'personas_que_bajan']) if (!esNum(I.meta?.[k])) err(`indicadores.meta.${k}`);
if (!Array.isArray(I.calidad_datos) || I.calidad_datos.some((c) => typeof c.regla !== 'string' || !esNum(c.filas))) err('indicadores.calidad_datos');
const tot = NIV.reduce((a, n) => a + I.por_nivel[n].inmuebles, 0);
if (tot !== d.inmuebles.length) err(`por_nivel suma ${tot} != ${d.inmuebles.length}`);
const totZ = d.plan.reduce((a, z) => a + z.inmuebles, 0);
if (totZ !== d.inmuebles.length) err(`plan cubre ${totZ} inmuebles != ${d.inmuebles.length}`);

const M = d.modelo;
if (typeof M.version !== 'string' || typeof M.descripcion !== 'string') err('modelo.version/descripcion');
for (const n of NIV) if (!Array.isArray(M.rangos?.[n]) || M.rangos[n].length !== 2) err(`modelo.rangos.${n}`);
if (d.zonas?.type !== 'FeatureCollection') err('zonas no es FeatureCollection');

// Propagación en cascada (no cambia puntaje ni meta)
if (!Array.isArray(d.propagacion) || d.propagacion.length !== d.plan.length) err(`propagacion: ${d.propagacion?.length} zonas != ${d.plan.length}`);
buscarNaN(d.propagacion, 'propagacion');
for (const z of d.propagacion ?? []) {
  const r = `propagacion ${z.id_zona}`;
  if (!['punto_desborde', 'viviendas'].includes(z.origen?.tipo)) err(`${r}.origen.tipo`);
  for (const k of ['viviendas_expuestas', 'personas_expuestas', 'fuera_de_la_zona']) if (!esNum(z[k])) err(`${r}.${k}`);
  if (z.viviendas_expuestas > z.expuestas.length) err(`${r} viviendas > expuestas`);
  if (z.geojson?.type !== 'FeatureCollection') err(`${r}.geojson`);
  if (!z.corta_la_cadena?.medida || !Array.isArray(z.supuestos) || !z.supuestos.length) err(`${r} sin medida o supuestos`);
}

if (errores.length) {
  console.error(`FALLA (${errores.length} errores):\n  ` + errores.join('\n  '));
  process.exit(1);
}
console.log(`OK: forma del contrato, sin NaN. ${d.inmuebles.length} inmuebles, ${d.plan.length} zonas, ${d.hogares.length} hogares, propagación en ${d.propagacion.length} zonas.`);
