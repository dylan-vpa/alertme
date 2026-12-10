// Datos abiertos de Barranquilla como contexto de la IA: recortado por lugar, sin inflar el prompt y apto para Fabric.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cargarTodo } from '../server/datos/index.js';
import { planTerritorial } from '../server/datos/territorial.js';
import * as tareas from '../server/ia/tareas.js';
import { construirCorpus } from '../server/ia/corpus.js';
import { aptaFabric } from '../server/ia/fabric.js';
import { evaluacionPublica } from '../server/api/ubicacion.js';
import { puedeVerDoc } from '../server/api/permisos.js';
import { lineaMunicipal } from '../server/datos_abiertos/index.js';
import { entornoZona, entornoPunto, textoEntorno, limpiar, documentosAbiertos, _usarDirectorio } from '../server/datos_abiertos/barranquilla.js';

const datos = await cargarTodo();
const SAN_ROQUE = [-74.781213, 10.967419]; // cerca del arroyo Rebolo, en la zona ZI-01

test('abiertos IA: el entorno de una zona trae sus barrios del POT, sus arroyos y el plan comunitario', () => {
  const e = entornoZona(datos, 'ZI-01');
  assert.ok(e.barrios.some((b) => b.nombre === 'La Luz'), 'barrio La Luz');
  assert.equal(e.arroyos[0].nombre, 'Arroyo Rebolo');
  assert.equal(e.arroyos[0].distancia_m, 0, 'el Rebolo cruza la zona');
  assert.equal(e.planes_comunitarios[0].barrio, 'La Luz');
  assert.ok(e.planes_comunitarios[0].puntos_de_encuentro.length > 5);
  const t = textoEntorno(e, { zona: true });
  for (const s of ['La Luz', 'Arroyo Rebolo', 'canalizado', 'puntos de encuentro']) assert.ok(t.includes(s), s);
});

test('abiertos IA: el entorno de un punto trae barrio, sector y arroyo cercano', () => {
  const e = entornoPunto(...SAN_ROQUE);
  assert.equal(e.barrio.nombre, 'San Roque');
  assert.match(e.sector, /San Roque/);
  assert.equal(e.suelo_urbano, true);
  assert.equal(e.arroyos[0].nombre, 'Arroyo Rebolo');
  assert.ok(e.arroyos[0].distancia_m > 0 && e.arroyos[0].distancia_m < 600);
});

test('abiertos IA: el plan de cada zona lleva su contexto real recortado y sigue siendo apto para QVAC Fabric', () => {
  let conEntorno = 0;
  for (const z of datos.plan) {
    const t = tareas.planZona(datos, z);
    if (t.usuario.includes('Datos abiertos de Barranquilla')) conEntorno++;
    const extra = t.usuario.includes('Datos abiertos de Barranquilla') ? t.usuario.slice(t.usuario.indexOf('Datos abiertos de Barranquilla')).length : 0;
    assert.ok(extra <= 1300, `${z.id_zona}: el contexto abierto suma ${extra} caracteres`);
    assert.ok(aptaFabric(t), `${z.id_zona}: el contexto abierto no debe bloquear Fabric`);
    assert.doesNotMatch(t.usuario, /#|INM-\d/);
  }
  assert.ok(conEntorno >= datos.plan.length - 2, `${conEntorno} de ${datos.plan.length} zonas con entorno`);
  const z = datos.plan.find((x) => x.id_zona === 'ZI-01');
  const t = tareas.planZona(datos, z);
  assert.ok(t.fuentes.some((f) => /Datos abiertos de Barranquilla/.test(f.fuente)));
  assert.match(t.plantilla(), /Arroyo Rebolo/);
  assert.match(t.plantilla(), /plan comunitario/);
});

test('abiertos IA: la explicación y la ficha de una vivienda usan el arroyo y el punto de encuentro de su barrio', () => {
  const x = datos.inmuebles.find((i) => entornoPunto(i.lon, i.lat)?.plan_comunitario && entornoPunto(i.lon, i.lat)?.arroyos.length);
  assert.ok(x, 'alguna vivienda de la muestra cae en un barrio con plan comunitario y arroyo cerca');
  const ficha = tareas.fichaFamilia(datos, x);
  assert.match(ficha.usuario, /Punto de encuentro del plan comunitario/);
  assert.match(ficha.plantilla(), /Su punto de encuentro:/);
  assert.match(ficha.plantilla(), /No cruce el /);
  const exp = tareas.explicar(datos, x);
  assert.match(exp.usuario, /Arroyos reales/);
});

test('abiertos IA: limpiar quita nomenclatura con #, teléfonos y la palabra dirección', () => {
  const s = limpiar('Cancha:  Calle 85 # 84-10; en dirección a la Vía 40. Llamar 300 123 4567. Dirección del colegio');
  assert.doesNotMatch(s, /#|300 123|[Dd]irecci/);
  assert.match(s, /hacia la Vía 40/);
});

test('abiertos IA: el corpus suma los planes comunitarios y el entorno de cada zona como documentos públicos', async () => {
  process.env.IA = 'off';
  const docs = await construirCorpus(datos);
  const abiertos = docs.filter((d) => d.tipo === 'datos_abiertos');
  assert.ok(abiertos.some((d) => d.id.startsWith('abiertos:plan:la-luz')), 'plan de La Luz');
  assert.ok(abiertos.some((d) => d.id.startsWith('abiertos:zona:ZI-01')), 'entorno de ZI-01');
  assert.ok(abiertos.some((d) => d.id.startsWith('abiertos:arroyos')));
  for (const d of abiertos.filter((x) => !x.id.startsWith('abiertos:municipio'))) assert.ok(puedeVerDoc('publico', d), d.id);
  for (const d of abiertos) assert.ok(d.texto.length <= 700, `${d.id}: trozo de ${d.texto.length}`);
  assert.ok(documentosAbiertos(datos).length >= 21 + datos.plan.length - 2);
  const municipio = abiertos.filter((d) => d.id.startsWith('abiertos:municipio'));
  for (const d of municipio) assert.ok(!puedeVerDoc('publico', d), 'los agregados de datos.gov.co son del panel de Prevención');
});

test('abiertos IA: el plan territorial y la ficha por dirección muestran el entorno real', async () => {
  const plan = planTerritorial(datos);
  const z = plan.zonas.find((x) => x.id_zona === 'ZI-01');
  assert.equal(z.datos_abiertos.arroyos[0].nombre, 'Arroyo Rebolo');
  assert.ok(z.acciones.some((a) => /plan comunitario de gestión del riesgo de La Luz/.test(a.accion)));
  assert.ok(z.acciones.some((a) => /Arroyo Rebolo/.test(a.accion)));
  const ev = await evaluacionPublica(datos, ...SAN_ROQUE);
  assert.equal(ev.entorno.barrio.nombre, 'San Roque');
  assert.equal(ev.entorno.arroyos[0].nombre, 'Arroyo Rebolo');
});

test('abiertos IA: sin datos del municipio guardados no hay línea municipal, y sin capas todo sigue funcionando', () => {
  assert.equal(typeof lineaMunicipal(), 'string');
  _usarDirectorio('no-existe');
  try {
    assert.equal(entornoPunto(...SAN_ROQUE), null);
    assert.equal(entornoZona(datos, 'ZI-01'), null);
    const t = tareas.planZona(datos, datos.plan[0]);
    assert.doesNotMatch(t.usuario, /Datos abiertos de Barranquilla/);
    assert.ok(!t.fuentes.some((f) => /Datos abiertos/.test(f.fuente)), 'sin capas no se cita la fuente de datos abiertos');
    assert.ok(t.fuentes.some((f) => /Plan de prevención y acción territorial/.test(f.fuente)), 'el plan de prevención sí se cita');
  } finally { _usarDirectorio(null); }
});
