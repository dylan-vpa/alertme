// Pruebas de las reglas de validación (node --test). Sin dependencias.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  leerFecha, leerNumero, reglasDe, cajaDe, validarCarga, validarUbicacion, validarHogares, resumenCalidad, explicarCalidad,
} from '../server/datos/validacion.js';
import { limpiarInmuebles } from '../server/datos/limpieza.js';
import { parseCsv } from '../server/datos/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOY = '2026-12-09';

// ---------- Zonas de prueba: una zona de inundación con polígono medio (grande) y alto (pequeño)
const cuadrado = (lon, lat, d) => [[[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]];
const props = { id_zona: 'ZI-01', nombre_zona: 'Inundación Prueba', tipo_amenaza: 'inundacion', localidad: 'Localidad Sur', barrios: 'La Esperanza, San Isidro', elemento: 'zona' };
const ZONAS = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { ...props, nivel_amenaza: 'media' }, geometry: { type: 'Polygon', coordinates: cuadrado(-74.8, 10.95, 0.01) } },
    { type: 'Feature', properties: { ...props, nivel_amenaza: 'alta' }, geometry: { type: 'Polygon', coordinates: cuadrado(-74.8, 10.95, 0.003) } },
  ],
};

const inm = (o = {}) => ({
  id_inmueble: 'INM-00001', barrio: 'San Isidro', localidad: 'Localidad Sur', latitud: '10.95', longitud: '-74.8', id_zona: 'ZI-01',
  tipo_amenaza: 'inundacion', nivel_amenaza: 'alta', distancia_cauce_m: '20', distancia_vegetacion_m: '', pendiente_terreno_pct: '2',
  uso: 'Residencial', estrato: '1', tipo_ocupacion: 'Informal', material_predominante: 'Madera', num_pisos: '1', anio_construccion_aprox: '2010',
  estado_estructural: 'Malo', tiene_alcantarillado: 'False', tiene_muro_contencion: '', eventos_previos: '1', fecha_ultimo_evento: '2022-10-14',
  num_hogares: '1', num_personas: '4', menores_5: '1', adultos_mayores: '0', personas_discapacidad: '0', fecha_ultima_visita: '2024-03-02', ...o,
});
const hog = (o = {}) => ({ id_hogar: 'HOG-00001', id_inmueble: 'INM-00001', num_personas: '4', menores_5: '1', adultos_mayores: '0', personas_discapacidad: '0', grupo_sisben: 'A', tenencia: 'Propia', acepta_notificaciones: 'True', ...o });
const ev = (o = {}) => ({ id_evento: 'EVT-0001', fecha: '2020-05-01', tipo_evento: 'Inundación', id_zona: 'ZI-01', barrio: 'San Isidro', latitud: '10.95', longitud: '-74.8', lluvia_mm_24h: '60', ...o });

const correr = (crudos, reglas = {}) => validarCarga({ inmuebles: [], hogares: [], eventos: [], estaciones: [], lluvia: [], costos: [], ...crudos }, ZONAS, reglas, { hoy: HOY });
const hallazgos = (v, regla) => v.registro.filter((r) => r.regla === regla);

// ---------- utilidades
test('leerFecha: ISO, día/mes/año, fechas que no existen y basura', () => {
  assert.equal(leerFecha('2024-03-02').iso, '2024-03-02');
  assert.equal(leerFecha('2026-09-03 15:00').iso, '2026-09-03 15:00');
  assert.equal(leerFecha('02/03/2024').iso, '2024-03-02'); // convención colombiana día/mes/año
  assert.ok(leerFecha('2026-02-30').error);
  assert.ok(leerFecha('ayer').error);
});

test('leerNumero: coma decimal y valores no numéricos', () => {
  assert.deepEqual(leerNumero('38,5'), { n: 38.5, reescrito: true });
  assert.equal(leerNumero('12').n, 12);
  assert.ok(leerNumero('abc').error);
});

test('reglasDe: el territorio sobreescribe sin perder los valores por defecto', () => {
  const R = reglasDe({ categorias: { uso: ['Residencial'] }, pendiente_max_pct: 80, tablas: { hogares: { rangos: { num_personas: [1, 12] } } } });
  assert.deepEqual(R.tablas.inmuebles.catalogos.uso, ['Residencial']);
  assert.deepEqual(R.tablas.inmuebles.rangos.pendiente_terreno_pct, [0, 80]);
  assert.deepEqual(R.tablas.hogares.rangos.num_personas, [1, 12]);
  assert.ok(R.tablas.hogares.catalogos.grupo_sisben.includes('A'));
});

test('cajaDe: sin caja del municipio usa las zonas más un margen', () => {
  const c = cajaDe(reglasDe({}), ZONAS);
  assert.ok(c[0] < -74.81 && c[2] > -74.79 && c[1] < 10.94 && c[3] > 10.96);
  assert.deepEqual(cajaDe(reglasDe({ caja_municipio: [1, 2, 3, 4] }), ZONAS), [1, 2, 3, 4]);
});

// ---------- duplicados
test('duplicados: fila idéntica y mismo id con datos distintos se excluyen y quedan registrados', () => {
  const v = correr({ inmuebles: [inm(), inm(), inm({ barrio: 'La Esperanza' })] });
  assert.equal(v.inmuebles.length, 1);
  assert.equal(hallazgos(v, 'duplicado').length, 1);
  assert.equal(hallazgos(v, 'llave_repetida').length, 1);
  assert.ok(v.registro.every((r) => r.accion === 'excluido'));
});

// ---------- coordenadas
test('coordenadas invertidas: se intercambian y se guarda el valor original', () => {
  const v = correr({ inmuebles: [inm({ latitud: '-74.8', longitud: '10.95' })] });
  const [r] = hallazgos(v, 'coordenadas_invertidas');
  assert.equal(r.accion, 'corregido');
  assert.equal(r.valor_original, '-74.8, 10.95');
  assert.equal(v.inmuebles[0].latitud, '10.95');
  assert.equal(v.inmuebles[0].longitud, '-74.8');
});

test('otro sistema de referencia: Web Mercator (EPSG:3857) se convierte a WGS84', () => {
  const x = (-74.8 * Math.PI / 180) * 6378137;
  const y = Math.log(Math.tan(Math.PI / 4 + (10.95 * Math.PI / 180) / 2)) * 6378137;
  const v = correr({ inmuebles: [inm({ latitud: String(y), longitud: String(x) })] });
  assert.equal(hallazgos(v, 'otro_sistema_referencia')[0].accion, 'corregido');
  assert.ok(Math.abs(Number(v.inmuebles[0].latitud) - 10.95) < 1e-5);
  assert.ok(Math.abs(Number(v.inmuebles[0].longitud) + 74.8) < 1e-5);
});

test('coordenadas fuera del municipio: el inmueble se excluye; el evento solo se marca', () => {
  const v = correr({ inmuebles: [inm({ latitud: '4.6', longitud: '-74.08' })], eventos: [ev({ latitud: '4.6', longitud: '-74.08' })] });
  assert.equal(v.inmuebles.length, 0);
  assert.equal(v.eventos.length, 1);
  const rs = hallazgos(v, 'fuera_del_municipio');
  assert.deepEqual(rs.map((r) => [r.tabla, r.accion]), [['inmuebles', 'excluido'], ['eventos', 'marcado']]);
});

test('sistema no reconocido (coordenadas planas en metros): se excluye el inmueble', () => {
  const v = correr({ inmuebles: [inm({ latitud: '1700000', longitud: '920000' })] });
  assert.equal(v.inmuebles.length, 0);
  assert.equal(hallazgos(v, 'otro_sistema_referencia')[0].accion, 'excluido');
});

// ---------- categorías
test('categorías mal escritas: tildes, mayúsculas y espacios se normalizan al catálogo', () => {
  const v = correr({ inmuebles: [inm({ tipo_amenaza: ' INUNDACIÓN ', estado_estructural: 'malo', barrio: 'SAN  ISIDRO', tiene_alcantarillado: 'sí' })] });
  const x = v.inmuebles[0];
  assert.equal(x.tipo_amenaza, 'inundacion');
  assert.equal(x.estado_estructural, 'Malo');
  assert.equal(x.barrio, 'San Isidro');
  assert.equal(x.tiene_alcantarillado, 'True');
  assert.equal(hallazgos(v, 'barrio_mal_escrito').length, 1);
  assert.equal(hallazgos(v, 'categoria_mal_escrita').length, 3);
});

test('categoría fuera del catálogo: campo opcional queda vacío y marcado; campo clave excluye', () => {
  const v = correr({ inmuebles: [inm({ material_predominante: 'Cartón' }), inm({ id_inmueble: 'INM-00002', nivel_amenaza: 'altísima' })] });
  assert.equal(v.inmuebles.length, 1);
  assert.equal(v.inmuebles[0].material_predominante, '');
  const rs = hallazgos(v, 'categoria_desconocida');
  assert.deepEqual(rs.map((r) => r.accion), ['marcado', 'excluido']);
});

// ---------- valores imposibles y fechas
test('valores fuera de rango: se dejan vacíos con su valor original en el registro', () => {
  const v = correr({ inmuebles: [inm({ pendiente_terreno_pct: '-5', anio_construccion_aprox: '2031', distancia_cauce_m: '12,5' })] });
  const x = v.inmuebles[0];
  assert.equal(x.pendiente_terreno_pct, '');
  assert.equal(x.anio_construccion_aprox, '');
  assert.equal(x.distancia_cauce_m, '12.5');
  assert.equal(hallazgos(v, 'valor_imposible')[0].valor_original, '-5');
  assert.equal(hallazgos(v, 'anio_imposible').length, 1);
  assert.equal(hallazgos(v, 'numero_mal_escrito').length, 1);
});

test('fechas: inválida o futura en campo opcional → vacía; en campo clave → se excluye una sola vez', () => {
  const v = correr({
    inmuebles: [inm({ fecha_ultima_visita: '2027-01-15', fecha_ultimo_evento: '2022-13-01' })],
    eventos: [ev({ fecha: '2026-12-13' }), ev({ id_evento: 'EVT-0002', fecha: '14/10/2022' })],
  });
  assert.equal(v.inmuebles[0].fecha_ultima_visita, '');
  assert.equal(v.inmuebles[0].fecha_ultimo_evento, '');
  assert.deepEqual(v.eventos.map((e) => [e.id_evento, e.fecha]), [['EVT-0002', '2022-10-14']]);
  const delEvento = v.registro.filter((r) => r.id_registro === 'EVT-0001');
  assert.equal(delEvento.length, 1);
  assert.equal(delEvento[0].accion, 'excluido');
  assert.equal(hallazgos(v, 'fecha_formato').length, 1);
});

test('visita anterior a la construcción: se trata como sin visita vigente', () => {
  const v = correr({ inmuebles: [inm({ anio_construccion_aprox: '2026', fecha_ultima_visita: '2024-06-28' })] });
  assert.equal(v.inmuebles[0].fecha_ultima_visita, '');
  assert.equal(hallazgos(v, 'visita_anterior_a_construccion')[0].valor_original, '2024-06-28');
});

// ---------- nulos clave e ids huérfanos
test('campo clave vacío: el registro se excluye', () => {
  const v = correr({ inmuebles: [inm({ id_zona: '' })] });
  assert.equal(v.inmuebles.length, 0);
  assert.equal(hallazgos(v, 'campo_clave_vacio')[0].campo, 'id_zona');
});

test('ids huérfanos: zona inexistente, hogar sin inmueble (también si el inmueble fue excluido) y estación con zonas que no existen', () => {
  const v = correr({
    inmuebles: [inm(), inm({ id_inmueble: 'INM-00002', id_zona: 'ZX-99' })],
    hogares: [hog(), hog({ id_hogar: 'HOG-00002', id_inmueble: 'INM-00002' }), hog({ id_hogar: 'HOG-00003', id_inmueble: 'INM-99999' })],
    estaciones: [{ id_estacion: 'EST-01', latitud: '10.95', longitud: '-74.8', zonas_cubiertas: 'ZI-01, ZZ-01' }],
    lluvia: [{ id_estacion: 'EST-09', fecha_hora: '2026-09-01 00:00', lluvia_mm: '3' }],
  });
  assert.deepEqual(v.inmuebles.map((x) => x.id_inmueble), ['INM-00001']);
  assert.deepEqual(v.hogares.map((h) => h.id_hogar), ['HOG-00001']);
  assert.equal(v.estaciones[0].zonas_cubiertas, 'ZI-01');
  assert.equal(v.lluvia.length, 0);
  const hs = hallazgos(v, 'id_huerfano');
  assert.ok(hs.find((r) => r.id_registro === 'HOG-00002').motivo.includes('fue excluido'));
  assert.equal(hs.length, 5); // inmueble, 2 hogares, estación (corregida), lluvia
});

test('coherencia con la zona: tipo de amenaza y localidad salen de la zona declarada', () => {
  const v = correr({ inmuebles: [inm({ tipo_amenaza: 'deslizamiento', localidad: 'Localidad Norte' })] });
  assert.equal(v.inmuebles[0].tipo_amenaza, 'inundacion');
  assert.equal(v.inmuebles[0].localidad, 'Localidad Sur');
  assert.equal(hallazgos(v, 'inconsistente_con_zona').length, 2);
});

// ---------- ubicación vs. polígono y hogares (después de limpiar)
test('nivel de amenaza vs. polígono: sube a alta (prevención); fuera de su zona se marca', () => {
  const v = correr({ inmuebles: [inm({ nivel_amenaza: 'media' }), inm({ id_inmueble: 'INM-00002', latitud: '10.975', longitud: '-74.8' })] });
  const { inmuebles } = limpiarInmuebles(v.inmuebles, ZONAS, v.registro);
  validarUbicacion(inmuebles, ZONAS, v.reglas, v.registro);
  assert.equal(inmuebles[0].nivel_amenaza, 'alta');
  assert.equal(hallazgos(v, 'nivel_amenaza_inconsistente')[0].accion, 'corregido');
  assert.equal(hallazgos(v, 'fuera_de_su_zona')[0].id_registro, 'INM-00002');
  assert.ok(inmuebles[1].alertas_calidad.some((a) => a.includes('fuera del polígono')));
});

test('nivel_vs_poligono = marcar: no cambia el dato', () => {
  const v = correr({ inmuebles: [inm({ nivel_amenaza: 'media' })] }, { nivel_vs_poligono: 'marcar' });
  const { inmuebles } = limpiarInmuebles(v.inmuebles, ZONAS, v.registro);
  validarUbicacion(inmuebles, ZONAS, v.reglas, v.registro);
  assert.equal(inmuebles[0].nivel_amenaza, 'media');
  assert.equal(hallazgos(v, 'nivel_amenaza_inconsistente')[0].accion, 'marcado');
});

test('personas del inmueble ≠ suma de sus hogares: manda la suma de los hogares', () => {
  const v = correr({ inmuebles: [inm({ num_personas: '9', num_hogares: '3' })], hogares: [hog(), hog({ id_hogar: 'HOG-00002', num_personas: '2', menores_5: '0' })] });
  const { inmuebles } = limpiarInmuebles(v.inmuebles, ZONAS, v.registro);
  validarHogares(v.hogares, inmuebles, v.registro);
  assert.equal(inmuebles[0].num_personas, 6);
  assert.equal(inmuebles[0].num_hogares, 2);
  assert.deepEqual(hallazgos(v, 'personas_no_cuadran').map((r) => r.campo), ['num_hogares', 'num_personas']);
});

test('imputaciones de limpieza quedan en el registro como "imputado"', () => {
  const v = correr({ inmuebles: [inm(), inm({ id_inmueble: 'INM-00002', material_predominante: '', estado_estructural: '' })] });
  limpiarInmuebles(v.inmuebles, ZONAS, v.registro);
  assert.deepEqual(v.registro.filter((r) => r.accion === 'imputado').map((r) => r.regla).sort(), ['vacio_estado', 'vacio_material']);
});

// ---------- resumen y texto
test('resumen: conteo por tipo, confiabilidad por zona y texto del chat', () => {
  const v = correr({ inmuebles: [inm(), inm(), inm({ id_inmueble: 'INM-00002', material_predominante: '' }), inm({ id_inmueble: 'INM-00003', id_zona: '' })] });
  const { inmuebles } = limpiarInmuebles(v.inmuebles, ZONAS, v.registro);
  const crudos = [inm(), inm(), inm({ id_inmueble: 'INM-00002' }), inm({ id_inmueble: 'INM-00003', id_zona: 'ZI-01' })];
  const r = resumenCalidad(v.registro, inmuebles, { inmuebles: 4 }, { zonas: ZONAS, crudosInmuebles: crudos });
  assert.equal(r.por_tipo.duplicados.excluidos, 1);
  assert.equal(r.por_tipo.nulos_campos_clave.registros, 2); // id_zona vacío + material imputado
  const z = r.confiabilidad_por_zona[0];
  assert.deepEqual([z.id_zona, z.inmuebles, z.con_hallazgos, z.excluidos], ['ZI-01', 2, 1, 1]);
  assert.equal(z.confiable_pct, 33.3);
  const t = explicarCalidad({ ...r, impacto: null });
  assert.match(t, /1 filas duplicadas/);
  assert.match(t, /Nada se borró en silencio/);
});

// ---------- sample real del reto (fecha de corte fija para que la prueba no dependa del día)
test('sample del reto: encuentra los errores sembrados', () => {
  const dir = path.join(ROOT, 'data/sample');
  const leer = (f) => parseCsv(fs.readFileSync(path.join(dir, f), 'utf8'));
  const zonas = JSON.parse(fs.readFileSync(path.join(dir, 'zonas_amenaza.geojson'), 'utf8'));
  const terr = JSON.parse(fs.readFileSync(path.join(ROOT, 'territorios/barranquilla.json'), 'utf8'));
  const v = validarCarga({
    inmuebles: leer('inmuebles.csv'), hogares: leer('hogares.csv'), eventos: leer('eventos_historicos.csv'),
    estaciones: leer('estaciones_lluvia.csv'), lluvia: leer('lluvia_horaria_sep2026.csv'), costos: leer('costos_referencia.csv'),
  }, zonas, terr.validacion, { hoy: HOY });
  const { inmuebles } = limpiarInmuebles(v.inmuebles, zonas, v.registro);
  validarUbicacion(inmuebles, zonas, v.reglas, v.registro);
  validarHogares(v.hogares, inmuebles, v.registro);
  const n = (regla) => hallazgos(v, regla).length;
  assert.equal(inmuebles.length, 910);
  assert.equal(n('duplicado'), 5);
  assert.equal(n('coordenadas_invertidas'), 3);
  assert.equal(n('barrio_mal_escrito'), 6);
  assert.equal(n('vacio_material'), 15);
  assert.equal(n('vacio_estado'), 22);
  assert.equal(n('construccion_2026'), 41);
  assert.equal(n('visita_anterior_a_construccion'), 27);
  assert.equal(n('nivel_amenaza_inconsistente'), 5);
  assert.equal(n('fuera_de_su_zona'), 2);
  assert.deepEqual(hallazgos(v, 'fecha_invalida').map((r) => [r.id_registro, r.accion]), [['EVT-0133', 'excluido']]);
  assert.equal(v.eventos.length, 139);
  assert.equal(v.hogares.length, 1220);
  assert.equal(n('id_huerfano'), 0);
  // Todas las coordenadas válidas quedan dentro de la caja del municipio.
  const c = v.caja;
  assert.ok(inmuebles.every((x) => x.lon >= c[0] && x.lon <= c[2] && x.lat >= c[1] && x.lat <= c[3]));
  // Cada hallazgo trae lo que pide el reto.
  for (const r of v.registro) for (const k of ['tabla', 'id_registro', 'regla', 'campo', 'valor_original', 'valor_corregido', 'accion', 'motivo']) assert.ok(k in r, `${r.regla} sin ${k}`);
});

test('cargarTodo: el modelo corre solo sobre datos validados y reporta el impacto', async () => {
  const { cargarTodo } = await import('../server/datos/index.js');
  const d = await cargarTodo();
  const excluidos = new Set(d.calidad.registro.filter((r) => r.tabla === 'inmuebles' && r.accion === 'excluido' && r.regla !== 'duplicado').map((r) => r.id_registro));
  assert.equal(d.inmuebles.length, new Set(d.inmuebles.map((x) => x.id_inmueble)).size);
  assert.ok(d.inmuebles.every((x) => !excluidos.has(x.id_inmueble)));
  assert.ok(d.eventos.every((e) => e.fecha.slice(0, 10) <= d.calidad.fecha_corte));
  assert.ok(d.calidad.impacto.validado && d.calidad.impacto.sin_validar);
  assert.equal(d.calidad.impacto.validado.criticos, d.indicadores.meta.criticos_antes);
  assert.equal(d.calidad.impacto.sin_validar.inmuebles, 915);
  assert.ok(d.indicadores.calidad_datos.every((c) => typeof c.regla === 'string' && Number.isInteger(c.filas)));
});

test('chat: «¿qué errores tenía la data?» y /calidad van a la intención calidad; «limpieza del cauce» no', async () => {
  const { crearIndices, detectarIntencion } = await import('../server/api/chat.js');
  const { cargarTodo } = await import('../server/datos/index.js');
  const idx = crearIndices(await cargarTodo());
  assert.equal(detectarIntencion('¿Qué errores tenía la data?', idx).intencion, 'calidad');
  assert.equal(detectarIntencion('/calidad', idx).intencion, 'calidad');
  assert.deepEqual(detectarIntencion('/calidad ZI-06', idx), { intencion: 'calidad', id_zona: 'ZI-06' });
  assert.equal(detectarIntencion('qué tan confiables son los datos de San Isidro', idx).id_zona, 'ZI-01');
  assert.notEqual(detectarIntencion('cuánto cuesta la limpieza del cauce', idx).intencion, 'calidad');
  assert.equal(detectarIntencion('plan para San Isidro', idx).intencion, 'zona');
});
