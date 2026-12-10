// Contraste de la muestra con la geografía real (server/datos/contraste.js). Solo marca: no corrige ni excluye.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrastarConTerritorio, leerDireccion, leerCapasContraste } from '../server/datos/contraste.js';
import { cargarTodo } from '../server/datos/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------- capas de prueba: un barrio real, un perímetro, una ciénaga, un arroyo y dos calles
const cuadrado = (lon, lat, d) => [[[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]];
const fc = (features) => ({ type: 'FeatureCollection', features });
const pol = (properties, coordinates) => ({ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates } });
const CAPAS = {
  barrios: fc([pol({ nombre: 'Rebolo', localidad: 'Suroriental' }, cuadrado(-74.78, 10.96, 0.01))]),
  sectores: fc([pol({ nombre: 'Rebolo, sector 1' }, cuadrado(-74.78, 10.96, 0.01))]),
  perimetro: fc([pol({ nombre: 'Suelo Urbano' }, cuadrado(-74.78, 10.96, 0.05))]),
  agua: fc([pol({ nombre: 'Ciénaga de Prueba' }, cuadrado(-74.75, 10.99, 0.005))]),
  arroyos: fc([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-74.79, 10.96], [-74.77, 10.96]] } }]),
  calles: { vias: [
    { n: 'Calle 10', l: [[[-74.79, 10.96], [-74.77, 10.96]]] },
    { n: 'Carrera 20', l: [[[-74.78, 10.95], [-74.78, 10.97]]] },
    { n: 'Carrera 90', l: [[[-74.85, 10.95], [-74.85, 10.97]]] },
  ] },
  fuentes: ['prueba'],
};
const inm = (o = {}) => ({ id_inmueble: 'INM-1', barrio: 'San Isidro', localidad: 'Localidad Suroriente', id_zona: 'ZI-01', tipo_amenaza: 'inundacion', lat: 10.96, lon: -74.78, distancia_cauce_m: 40, ...o });

test('leerDireccion entiende la nomenclatura de calle y carrera', () => {
  assert.deepEqual(leerDireccion('Calle 60 # 28-12'), { via: 'Calle 60', cruce: 'Carrera 28' });
  assert.deepEqual(leerDireccion('Carrera 5b # 70-10'), { via: 'Carrera 5B', cruce: 'Calle 70' });
  assert.equal(leerDireccion('Manzana 4 lote 2'), null);
  assert.equal(leerDireccion(''), null);
});

test('un punto bien ubicado no se marca; se informa su barrio real', () => {
  const r = contrastarConTerritorio({ inmuebles: [inm()] }, CAPAS, { direcciones: new Map([['INM-1', 'Calle 10 # 20-15']]) });
  assert.deepEqual(r.casos, []);
  assert.equal(r.resumen.con_barrio_real, 1);
  assert.equal(r.resumen.localidad_coincide, 1);
  assert.equal(r.resumen.barrio_coincide, 0); // «San Isidro» no es el barrio real (Rebolo)
  assert.deepEqual(r.barrios[0].barrios_reales, [{ nombre: 'Rebolo', inmuebles: 1 }]);
  assert.equal(r.por_zona[0].arroyo_real_mediana_m, 0);
});

test('marca dirección que no cuadra, punto en el agua, fuera del Distrito y localidad distinta', () => {
  const r = contrastarConTerritorio({
    inmuebles: [
      inm({ id_inmueble: 'INM-DIR' }),
      inm({ id_inmueble: 'INM-AGUA', lat: 10.99, lon: -74.75 }),
      inm({ id_inmueble: 'INM-FUERA', lat: 10.80, lon: -74.95 }),
      inm({ id_inmueble: 'INM-LOC', localidad: 'Localidad Norte' }),
    ],
    eventos: [{ id_evento: 'EVT-1', latitud: '10.99', longitud: '-74.75' }],
  }, CAPAS, { direcciones: new Map([['INM-DIR', 'Calle 10 # 90-15']]) });
  const de = (regla) => r.casos.filter((c) => c.regla === regla).map((c) => c.id_registro);
  assert.deepEqual(de('direccion_no_cuadra'), ['INM-DIR']);
  assert.deepEqual(de('en_cuerpo_de_agua'), ['INM-AGUA', 'EVT-1']);
  assert.deepEqual(de('fuera_del_distrito'), ['INM-FUERA']); // el punto en el agua no se cuenta además como «fuera»
  assert.deepEqual(de('localidad_no_cuadra'), ['INM-LOC']);
  assert.ok(r.casos.every((c) => c.accion === 'marcado'));
  assert.equal(r.eventos.en_cuerpo_de_agua, 1);
});

test('con municipios del DANE: manda el límite municipal y se nombra el municipio vecino', () => {
  const capas = {
    ...CAPAS, municipio_propio: 'BARRANQUILLA',
    municipios: fc([
      pol({ nombre: 'BARRANQUILLA' }, cuadrado(-74.78, 10.96, 0.08)),
      pol({ nombre: 'GALAPA' }, cuadrado(-74.95, 10.80, 0.05)),
    ]),
  };
  const r = contrastarConTerritorio({
    inmuebles: [
      inm({ id_inmueble: 'INM-GALAPA', lat: 10.80, lon: -74.95 }),
      inm({ id_inmueble: 'INM-BORDE', lat: 10.96, lon: -74.72 }), // dentro de Barranquilla (DANE), fuera del perímetro del POT
    ],
  }, capas);
  const de = (regla) => r.casos.filter((c) => c.regla === regla);
  assert.deepEqual(de('fuera_del_distrito').map((c) => c.id_registro), ['INM-GALAPA']);
  assert.match(de('fuera_del_distrito')[0].detalle, /cae en Galapa/);
  assert.deepEqual(de('fuera_del_perimetro_pot').map((c) => c.id_registro), ['INM-BORDE']);
  assert.deepEqual(r.resumen.fuera_por_municipio, [{ nombre: 'Galapa', inmuebles: 1 }]);
});

test('sin capas declaradas no hay contraste; con un archivo que falta se informa el error', async () => {
  assert.equal(contrastarConTerritorio({ inmuebles: [inm()] }, null), null);
  const capas = await leerCapasContraste({ barrios: 'no/existe.geojson' }, ROOT);
  assert.match(contrastarConTerritorio({ inmuebles: [inm()] }, capas).error, /No se pudieron leer/);
});

test('con la muestra del reto: solo marca, no altera la muestra ni las cifras de calidad', async () => {
  const hash = () => Object.fromEntries(fs.readdirSync(path.join(ROOT, 'data/sample')).map((f) =>
    [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'data/sample', f))).digest('hex')]));
  const antes = hash();
  const datos = await cargarTodo();
  const c = datos.calidad.contraste_real;
  assert.ok(c && !c.error, c?.error);
  assert.deepEqual(hash(), antes);
  // Ningún caso del contraste entra al registro de calidad (la confiabilidad no cambia).
  const reglas = new Set(Object.keys(c.reglas));
  assert.ok(!datos.calidad.registro.some((r) => reglas.has(r.regla)));
  assert.equal(c.resumen.inmuebles, datos.inmuebles.length);
  // Lo que se sabe de la muestra: barrios inventados, direcciones que no corresponden al punto y puntos en la
  // Ciénaga de Mallorquín o fuera del Distrito (zonas del norte y del suroccidente).
  assert.equal(c.resumen.barrio_coincide, 0);
  assert.ok(c.resumen.direccion_no_cuadra / c.resumen.direccion_evaluada > 0.9);
  assert.ok(c.resumen.en_cuerpo_de_agua > 0);
  assert.equal(c.por_zona.find((z) => z.id_zona === 'ZF-01').fuera_del_distrito, 50);
  // Con el límite del DANE, la zona ZF-01 «Villa Linda» cae completa en Galapa.
  assert.deepEqual(c.por_zona.find((z) => z.id_zona === 'ZF-01').municipios_fuera, [{ nombre: 'Galapa', inmuebles: 50 }]);
  assert.ok(c.casos.every((x) => x.accion === 'marcado'));
});
