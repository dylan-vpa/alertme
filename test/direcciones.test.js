// Dirección → barrio sin geocodificador: normalización colombiana, k-anonimato del tramo y Ley 1581.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// La lluvia vigente sale de Open-Meteo: en estas pruebas no hay red ni descarga guardada (CLIMA_SIN_DATOS),
// y los flujos del agente viven en un directorio temporal.
import _os from 'node:os';
import _path from 'node:path';
import _fs from 'node:fs';
{
  const dir = _fs.mkdtempSync(_path.join(_os.tmpdir(), 'publico-'));
  process.env.CLIMA_ARCHIVO = _path.join(dir, 'sin-clima.json');
  process.env.AGENTE_ARCHIVO = _path.join(dir, 'flujos.json');
  globalThis.fetch = async () => { throw new Error('Sin red en las pruebas'); };
}


const { cargarTodo } = await import('../server/datos/index.js');
const { crearRutas } = await import('../server/api/rutas.js');
const { normalizarDireccion, ubicarDireccion, indiceVias, cargarVias, MINIMO_TRAMO, MAX_CANDIDATOS } = await import('../server/api/direcciones.js');
const datos = await cargarTodo();
const manejar = crearRutas(datos);

async function pedir(metodo, ruta, { body, rol = 'publico' } = {}) {
  const req = { method: metodo, headers: {}, on(ev, fn) { if (ev === 'data' && body) fn(JSON.stringify(body)); if (ev === 'end') fn(); return this; } };
  let status = 200, cuerpo = '';
  const res = { statusCode: 200, headersSent: false, setHeader() {}, writeHead(s) { status = s; this.headersSent = true; }, end(b) { cuerpo = b ?? ''; } };
  try { await manejar(req, res, new URL(`http://x${ruta}`), rol); } catch (e) { return { status: e.status || 500, json: { error: e.message } }; }
  return { status: res.statusCode !== 200 ? res.statusCode : status, json: cuerpo ? JSON.parse(cuerpo) : null };
}

test('normaliza direcciones colombianas en sus formas comunes', () => {
  const casos = {
    'Calle 60 # 28-12': 'Calle 60 # 28-12',
    'cl 60 no 28 12': 'Calle 60 # 28-12',
    'CLL60 N° 28-12': 'Calle 60 # 28-12',
    'Cra. 45B # 12-30 sur': 'Carrera 45B # 12-30',
    'kr 5 #3-20': 'Carrera 5 # 3-20',
    'Diagonal 21 bis 3 - 4': 'Diagonal 21 Bis # 3-4',
    'Tv 8': 'Transversal 8',
    'Av Calle 30 # 2-1': 'Avenida Calle 30 # 2-1',
  };
  for (const [entrada, esperado] of Object.entries(casos)) assert.equal(normalizarDireccion(entrada)?.texto, esperado, entrada);
  assert.equal(normalizarDireccion('hola mundo'), null);
  assert.equal(normalizarDireccion(''), null);
});

test('dirección del territorio: ofrece solo barrios del tramo, nunca una vivienda', async () => {
  const vias = await cargarVias(datos);
  const r = ubicarDireccion(datos, vias, 'cl 60 no 28 12');
  assert.ok(['barrio', 'elegir'].includes(r.estado));
  assert.equal(r.direccion, 'Calle 60 # 28-12');
  assert.ok(r.candidatos.length >= 1 && r.candidatos.length <= MAX_CANDIDATOS);
  const nombres = new Set(datos.inmuebles.map((x) => x.barrio));
  for (const c of r.candidatos) {
    assert.deepEqual(Object.keys(c).sort(), ['localidad', 'nombre']);
    assert.ok(nombres.has(c.nombre));
  }
});

test('k-anonimato: con menos de MINIMO_TRAMO viviendas en la vía no responde barrio', () => {
  const pocos = { inmuebles: [{ id_inmueble: 'INM-1', barrio: 'Uno', localidad: 'L' }, { id_inmueble: 'INM-2', barrio: 'Dos', localidad: 'L' }] };
  const vias = indiceVias(pocos, new Map([['INM-1', 'Calle 1 # 2-3'], ['INM-2', 'Calle 1 # 2-5']]));
  const r = ubicarDireccion(pocos, vias, 'Calle 1 # 2-3');
  assert.equal(r.estado, 'sin_coincidencia');
  assert.deepEqual(r.candidatos, []);
  // Con MINIMO_TRAMO viviendas en el tramo, sí responde (solo el barrio).
  const muchos = { inmuebles: Array.from({ length: MINIMO_TRAMO }, (_, i) => ({ id_inmueble: `INM-${i}`, barrio: 'Uno', localidad: 'L' })) };
  const v2 = indiceVias(muchos, new Map(muchos.inmuebles.map((x, i) => [x.id_inmueble, `Calle 1 # 2-${i}`])));
  const r2 = ubicarDireccion(muchos, v2, 'Calle 1 # 2-0');
  assert.equal(r2.estado, 'barrio');
  assert.deepEqual(r2.candidatos, [{ nombre: 'Uno', localidad: 'L' }]);
});

test('vía que no está en los datos: lo dice y no inventa ubicación', async () => {
  const vias = await cargarVias(datos);
  const r = ubicarDireccion(datos, vias, 'Carrera 5 # 3-20');
  assert.equal(r.estado, 'sin_coincidencia');
  assert.deepEqual(r.candidatos, []);
  assert.match(r.mensaje, /¿Cuál es su barrio\?/);
  assert.equal(ubicarDireccion(datos, vias, 'asdf').estado, 'no_entendida');
});

test('API pública de dirección: POST, solo agregados y sin datos de vivienda', async () => {
  const textos = ['Calle 60 # 28-12', 'Calle 13 # 44-72', 'Calle 87 # 11-91', 'Calle 5 # 3-20, Las Garzas', 'Carrera 5', '???'];
  for (const texto of textos) {
    const r = await pedir('POST', '/api/publico/direccion', { body: { texto } });
    assert.equal(r.status, 200, texto);
    const s = JSON.stringify(r.json);
    // El punto que devuelve es el cruce de la vía que la persona escribió, nunca la coordenada de una vivienda.
    assert.doesNotMatch(s, /INM-|HOG-|latitud|longitud|puntaje|telefono/, texto);
    for (const k of ['candidatos', 'direccion', 'estado', 'lugares', 'mensaje']) assert.ok(k in r.json, `${texto}: falta ${k}`);
  }
  // Una vía que no está en el mapa de calles cae en la capa de demostración (vías y barrios de la muestra).
  const g = await pedir('POST', '/api/publico/direccion', { body: { texto: 'Calle 999 # 3-20, Las Garzas' } });
  assert.equal(g.json.estado, 'barrio');
  assert.equal(g.json.candidatos[0].nombre, 'Las Garzas');
});

test('estado de la lluvia en portada: solo zonas, sin viviendas', async () => {
  const r = await pedir('GET', '/api/publico/estado');
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json).sort(), ['codigo', 'desactualizado', 'fecha_demo', 'fecha_hora', 'fuente', 'hora_pico', 'zonas_en_alerta', 'zonas_en_alerta_pico']);
  assert.equal(r.json.codigo, 'CLIMA_SIN_DATOS', 'sin red ni descarga guardada no se inventa la lluvia vigente');
  for (const id of [...r.json.zonas_en_alerta, ...r.json.zonas_en_alerta_pico]) assert.match(id, /^Z[A-Z]-\d+$/);
  assert.doesNotMatch(JSON.stringify(r.json), /INM-|HOG-/);
});
