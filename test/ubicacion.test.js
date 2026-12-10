// Cualquier dirección de la ciudad → punto en el mapa → exposición a las zonas de amenaza.
// Índice local de calles (OpenStreetMap), Nominatim simulado, integraciones activables y fecha exacta de la demo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ubicacion-'));
process.env.CLIMA_ARCHIVO = path.join(dir, 'sin-clima.json');
process.env.AGENTE_ARCHIVO = path.join(dir, 'flujos.json');
process.env.INTEGRACIONES_ARCHIVO = path.join(dir, 'integraciones.json');
delete process.env.OPENWEATHER_API_KEY;
const llamadas = [];
globalThis.fetch = async (url) => { llamadas.push(String(url)); throw new Error('Sin red en las pruebas'); };

const { cargarTodo } = await import('../server/datos/index.js');
const { crearRutas } = await import('../server/api/rutas.js');
const { interpretarDireccion, indiceCalles } = await import('../server/geo/calles.js');
const { evaluarPunto, enMunicipio } = await import('../server/geo/punto.js');
const { buscarDireccion } = await import('../server/api/ubicacion.js');
const { buscarLugares, olvidarLugares } = await import('../server/geo/nominatim.js');
const { consultarOpenWeather } = await import('../server/clima/openweather.js');
const { climaZonas } = await import('../server/clima/openmeteo.js');
const { abrirBitacora } = await import('../server/notificaciones/almacen.js');
const integ = await import('../server/integraciones/index.js');

const datos = await cargarTodo();
const almacen = abrirBitacora(':memory:');
const manejar = crearRutas(datos, { almacen, env: {}, intervalo: 0 });

async function pedir(metodo, ruta, { body, rol = 'publico' } = {}) {
  const req = { method: metodo, headers: {}, on(ev, fn) { if (ev === 'data' && body) fn(JSON.stringify(body)); if (ev === 'end') fn(); return this; } };
  let status = 200, cuerpo = '';
  const res = { statusCode: 200, headersSent: false, setHeader() {}, writeHead(s) { status = s; this.headersSent = true; }, end(b) { cuerpo = b ?? ''; } };
  try { await manejar(req, res, new URL(`http://x${ruta}`), rol); } catch (e) { return { status: e.status || 500, json: { error: e.message } }; }
  return { status: res.statusCode !== 200 ? res.statusCode : status, json: cuerpo ? JSON.parse(cuerpo) : null };
}

test('interpreta la nomenclatura colombiana en sus formas comunes', () => {
  const d = interpretarDireccion('cl 72 no 46 30');
  assert.equal(d.tipo, 'Calle');
  assert.equal(d.via.numero, 72);
  assert.equal(d.cruce.numero, 46);
  assert.equal(d.placa, 30);
  assert.equal(interpretarDireccion('Cra. 45B # 12-30').via.letra, 'B');
  assert.equal(interpretarDireccion('Calle 60').cruce, null);
  assert.equal(interpretarDireccion('estadio metropolitano'), null);
});

test('índice local: ubica el cruce dentro del municipio y pide el cruce si falta', async () => {
  const idx = await indiceCalles();
  assert.ok(idx, 'falta data/calles/barranquilla.json.gz (node scripts/calles-osm.mjs)');
  assert.ok(idx.vias > 1000);
  const u = idx.ubicar(interpretarDireccion('Calle 72 # 46-30'));
  assert.equal(u.estado, 'ubicada');
  assert.equal(u.precision, 'cuadra');
  assert.ok(enMunicipio(datos, u.lon, u.lat));
  assert.match(u.etiqueta, /72.*46/);
  assert.equal(idx.ubicar(interpretarDireccion('Calle 60')).estado, 'falta_cruce');
  assert.equal(idx.ubicar(interpretarDireccion('Calle 999 # 1-1')).estado, 'sin_via');
});

test('exposición del punto: dentro, cerca o fuera de una zona de amenaza', () => {
  const dentro = evaluarPunto(datos, -74.7755, 10.9655);
  assert.equal(dentro.exposicion, 'dentro_alta');
  assert.equal(dentro.zona.id_zona, 'ZI-01');
  const fuera = evaluarPunto(datos, -74.80545, 10.99456);
  assert.equal(fuera.exposicion, 'fuera');
  assert.ok(fuera.zona.distancia_m > 250);
});

test('dirección dentro de una zona: marca el punto y trae la ficha pública, sin datos de vivienda', async () => {
  const r = await buscarDireccion(datos, 'Calle 35 # 43-10', { conLugares: false });
  assert.equal(r.estado, 'ubicada');
  assert.equal(r.punto.metodo, 'indice_local');
  assert.equal(r.evaluacion.exposicion, 'dentro_alta');
  assert.equal(r.evaluacion.nivel, 'muy_alto');
  assert.equal(r.evaluacion.resumen_zona.id_zona, r.evaluacion.zona.id_zona);
  assert.ok(r.evaluacion.consejos.length >= 1);
  assert.doesNotMatch(JSON.stringify(r), /INM-|HOG-|telefono|puntaje|id_inmueble/);
});

test('texto libre: lugares de Nominatim (simulado), filtrados al municipio; sin red lo dice', async () => {
  const dentro = { etiqueta: 'Estadio', detalle: 'Barranquilla', lon: -74.8187, lat: 10.9268 };
  const lejos = { etiqueta: 'Estadio de otra ciudad', detalle: 'Bogotá', lon: -74.08, lat: 4.64 };
  const uno = await buscarDireccion(datos, 'estadio metropolitano', { conLugares: true, lugares: async () => [dentro, lejos] });
  assert.equal(uno.estado, 'ubicada');
  assert.equal(uno.punto.metodo, 'nominatim');
  const varios = await buscarDireccion(datos, 'parque', { conLugares: true, lugares: async () => [dentro, { ...dentro, etiqueta: 'Otro', lat: 10.99, lon: -74.80 }] });
  assert.equal(varios.estado, 'elegir_lugar');
  assert.equal(varios.lugares.length, 2);
  const caido = await buscarDireccion(datos, 'parque', { conLugares: true, lugares: async () => { throw new Error('x'); } });
  assert.equal(caido.estado, 'sin_servicio');
  const apagado = await buscarDireccion(datos, 'parque', { conLugares: false });
  assert.equal(apagado.estado, 'no_entendida');
});

test('Nominatim: una petición acotada al municipio, con agente genérico y caché', async () => {
  olvidarLugares();
  const vistas = [];
  const fetchImpl = async (url, opciones) => {
    vistas.push({ url: new URL(url), cabeceras: opciones?.headers ?? {} });
    return { ok: true, json: async () => [{ display_name: 'Parque Venezuela, El Prado, Barranquilla', name: 'Parque Venezuela', lon: '-74.80', lat: '10.99', class: 'leisure' }] };
  };
  const caja = datos.calidad.caja_municipio;
  const a = await buscarLugares('parque venezuela', { caja, municipio: 'Barranquilla', fetchImpl, env: {}, espera: 0 });
  const b = await buscarLugares('Parque  Venezuela', { caja, municipio: 'Barranquilla', fetchImpl, env: {}, espera: 0 });
  assert.equal(a[0].etiqueta, 'Parque Venezuela');
  assert.deepEqual(a, b);
  assert.equal(vistas.length, 1, 'la segunda búsqueda sale de la caché');
  assert.equal(vistas[0].url.searchParams.get('bounded'), '1');
  assert.equal(vistas[0].url.searchParams.get('countrycodes'), 'co');
  const agente = Object.entries(vistas[0].cabeceras).find(([k]) => k.toLowerCase() === 'user-agent')?.[1] ?? '';
  assert.match(agente, /AlertMe/);
  assert.doesNotMatch(agente, /@/, 'el agente no lleva correos ni datos personales');
  olvidarLugares();
});

test('API: /direccion y /punto cuentan la consulta sin guardar la dirección; el punto fuera del municipio se rechaza', async () => {
  const antes = almacen.consultas('2000-01-01').reduce((s, f) => s + f.n, 0);
  const d = await pedir('POST', '/api/publico/direccion', { body: { texto: 'Calle 35 # 43-10' } });
  assert.equal(d.status, 200);
  assert.equal(d.json.estado, 'ubicada');
  const p = await pedir('POST', '/api/publico/punto', { body: { lon: d.json.punto.lon, lat: d.json.punto.lat, origen: 'mapa' } });
  assert.equal(p.json.evaluacion.exposicion, d.json.evaluacion.exposicion);
  assert.equal((await pedir('POST', '/api/publico/punto', { body: { lon: -74.08, lat: 4.64 } })).status, 400);
  assert.equal((await pedir('POST', '/api/publico/punto', { body: {} })).status, 400);
  const filas = almacen.consultas('2000-01-01');
  assert.equal(filas.reduce((s, f) => s + f.n, 0), antes + 2);
  assert.deepEqual(Object.keys(filas[0]).sort(), ['dia', 'exposicion', 'id_zona', 'n', 'origen']);
  assert.doesNotMatch(JSON.stringify(filas), /Calle 35|-74\.\d|10\.9\d/);
});

test('inscripción desde la dirección: queda la zona y la cuadra; Prevención la ve con el teléfono enmascarado', async () => {
  const d = await pedir('POST', '/api/publico/direccion', { body: { texto: 'Calle 35 # 43-10' } });
  const ins = await pedir('POST', '/api/publico/alertas', { body: { canal: 'sms', consentimiento: true, telefono: '300 765 4321', punto: d.json.punto } });
  assert.equal(ins.status, 200);
  assert.equal(ins.json.id_zona, d.json.evaluacion.zona.id_zona);
  assert.doesNotMatch(JSON.stringify(ins.json), /3007654321/);
  assert.equal((await pedir('POST', '/api/publico/alertas', { body: { canal: 'sms', consentimiento: true, telefono: '3007654321', punto: { lon: 0, lat: 0 } } })).status, 400);
  assert.equal((await pedir('GET', '/api/ciudadania/inscripciones')).status, 403);
  assert.equal((await pedir('GET', '/api/ciudadania/inscripciones', { rol: 'campo' })).status, 403);
  const lista = await pedir('GET', '/api/ciudadania/inscripciones', { rol: 'funcionario' });
  assert.equal(lista.status, 200);
  const fila = lista.json.inscripciones.find((f) => f.id_zona === ins.json.id_zona);
  assert.equal(fila.telefono, '300*****21');
  assert.equal(fila.exposicion, 'dentro_alta');
  assert.equal(String(fila.lon).split('.')[1].length <= 3, true, 'solo la cuadra (3 decimales)');
  assert.doesNotMatch(JSON.stringify(lista.json), /3007654321/);
  const c = await pedir('GET', '/api/ciudadania/consultas?dias=7', { rol: 'funcionario' });
  assert.equal(c.status, 200);
  assert.equal(c.json.por_dia.length, 7);
  assert.ok(c.json.total >= 1 && c.json.en_zona >= 1);
  assert.equal((await pedir('GET', '/api/ciudadania/consultas')).status, 403);
});

test('integraciones: solo Prevención; se apagan y encienden; nunca muestran el valor de una llave', async () => {
  assert.equal((await pedir('GET', '/api/integraciones')).status, 403);
  process.env.OPENWEATHER_API_KEY = 'secreto-de-prueba';
  const e = await pedir('GET', '/api/integraciones', { rol: 'funcionario' });
  assert.equal(e.status, 200);
  assert.doesNotMatch(JSON.stringify(e.json), /secreto-de-prueba/);
  assert.deepEqual(e.json.integraciones.map((i) => i.id), ['calles_osm', 'nominatim', 'open_meteo', 'openweather', 'ideam']);
  delete process.env.OPENWEATHER_API_KEY;
  assert.equal((await pedir('POST', '/api/integraciones/openweather', { rol: 'funcionario', body: { activa: true } })).status, 409, 'sin llave no se enciende');
  assert.equal((await pedir('POST', '/api/integraciones/calles_osm', { rol: 'funcionario', body: { activa: false } })).status, 400);
  assert.equal((await pedir('POST', '/api/integraciones/nominatim', { rol: 'publico', body: { activa: false } })).status, 403);
  const off = await pedir('POST', '/api/integraciones/nominatim', { rol: 'funcionario', body: { activa: false } });
  assert.equal(off.json.integraciones.find((i) => i.id === 'nominatim').estado, 'apagada');
  assert.equal(integ.integracionActiva('nominatim'), false);
  await pedir('POST', '/api/integraciones/nominatim', { rol: 'funcionario', body: { activa: true } });
  assert.equal(integ.integracionActiva('nominatim'), true);
});

test('fecha exacta de la demo: con el clima en tiempo real apagado, la lluvia sale de la muestra en esa fecha', async () => {
  await pedir('POST', '/api/integraciones/open_meteo', { rol: 'funcionario', body: { activa: false } });
  assert.equal((await pedir('POST', '/api/integraciones/fecha-demo', { rol: 'funcionario', body: { fecha_hora: '2030-01-01 10:00' } })).status, 400);
  const r = await pedir('POST', '/api/integraciones/fecha-demo', { rol: 'funcionario', body: { fecha_hora: '2026-09-14T15:00' } });
  assert.equal(r.json.datos.modo, 'muestra');
  assert.equal(r.json.datos.fecha_demo, '2026-09-14 15:00');
  const antes = llamadas.length;
  const clima = await climaZonas(datos);
  assert.equal(clima.fuente, 'muestra');
  assert.equal(clima.fecha_demo, '2026-09-14 15:00');
  assert.equal(llamadas.length, antes, 'en modo muestra no se llama a ninguna API de clima');
  const estado = await pedir('GET', '/api/publico/estado');
  assert.equal(estado.json.fuente, 'muestra');
  assert.equal(estado.json.fecha_demo, '2026-09-14 15:00');
  assert.equal(estado.json.codigo, undefined);
  // Al volver a encender Open-Meteo (sin red en la prueba) no se inventa nada.
  await pedir('POST', '/api/integraciones/open_meteo', { rol: 'funcionario', body: { activa: true } });
  assert.equal((await pedir('GET', '/api/publico/estado')).json.codigo, 'CLIMA_SIN_DATOS');
});

test('OpenWeather (simulado): reparte la lluvia de 3 horas en 48 horas y no funciona sin llave', async () => {
  const ahora = Date.parse('2026-12-10T15:20:00Z');
  const base = Math.floor(ahora / 3600_000) * 3600;
  const lista = Array.from({ length: 20 }, (_, i) => ({ dt: base + (i + 1) * 3 * 3600, rain: i === 0 ? { '3h': 9 } : undefined, pop: 0.5, main: { temp: 30 }, wind: { speed: 2 } }));
  const urls = [];
  const fetchImpl = async (url) => { urls.push(new URL(url)); return { ok: true, json: async () => ({ list: lista }) }; };
  const zonas = [{ id_zona: 'Z', centroide: [-74.8, 10.98] }];
  const [serie] = await consultarOpenWeather(zonas, { fetchImpl, ahora, env: { OPENWEATHER_API_KEY: 'k' } });
  assert.equal(serie.length, 48);
  assert.equal(serie[0].lluvia_mm_h, 3);
  assert.equal(serie[5].lluvia_mm_h, 0);
  assert.equal(urls[0].searchParams.get('lat'), '10.98');
  await assert.rejects(() => consultarOpenWeather(zonas, { fetchImpl, ahora, env: {} }), /OPENWEATHER_API_KEY/);
});
