import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cargarTodo } from '../server/datos/index.js';
import { crearRutas } from '../server/api/rutas.js';
import { alertasLluvia } from '../server/api/alertas.js';
import { alertasLluviaReal, climaZonas, resumirClima } from '../server/clima/openmeteo.js';
import { obtenerFlujo, guardarFlujo, _reiniciar as reiniciarFlujos } from '../server/agente/flujos.js';

// Los flujos del agente de estas pruebas viven en un directorio temporal (nunca en data/agente/).
process.env.AGENTE_ARCHIVO = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agente-clima-')), 'flujos.json');

const territorio = await cargarTodo();
const HORA = 3_600_000;
const FECHA = Date.parse('2026-12-09T19:55:00Z');
const inicioLocal = Date.parse('2026-12-09T14:00:00Z');

// Cada prueba guarda la «última respuesta real» en un directorio temporal propio (nunca en data/clima/).
function tiempoSimulado(t) {
  const anterior = process.env.CLIMA_ARCHIVO;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clima-'));
  process.env.CLIMA_ARCHIVO = path.join(dir, 'ultima.json');
  t.after(() => {
    anterior === undefined ? delete process.env.CLIMA_ARCHIVO : process.env.CLIMA_ARCHIVO = anterior;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  let ahora = FECHA;
  t.mock.method(Date, 'now', () => ahora);
  return (ms) => { ahora += ms; };
}

function loteSimulado(url) {
  const n = url.searchParams.get('latitude').split(',').length;
  const inicio = Math.floor(Date.now() / HORA) * HORA - 5 * HORA;
  const horas = (fn) => Array.from({ length: 48 }, (_, i) => fn(i));
  const sitio = { hourly: {
    time: horas((i) => new Date(inicio + i * HORA).toISOString().slice(0, 16)),
    precipitation: horas((i) => i === 7 ? 50 : i === 2 ? 15 : 2),
    precipitation_probability: horas((i) => i === 9 ? 81 : 30),
    temperature_2m: horas(() => 28),
    wind_speed_10m: horas(() => 11),
    weather_code: horas(() => 61),
  } };
  return Response.json(n === 1 ? sitio : Array.from({ length: n }, () => sitio));
}

function cliente(datos) {
  const manejar = crearRutas(datos);
  return async (ruta, rol = 'publico', body) => {
    const url = new URL(ruta, 'http://localhost');
    const req = { method: body ? 'POST' : 'GET', headers: {}, on(evento, fn) {
      if (evento === 'data' && body) fn(JSON.stringify(body));
      if (evento === 'end') fn();
      return this;
    } };
    const partes = [];
    const res = new Writable({ write(chunk, _encoding, done) { partes.push(chunk); done(); } });
    res.statusCode = 200;
    res.setHeader = res.setHeaders = () => {};
    res.writeHead = (status) => { res.statusCode = status; res.headersSent = true; };
    try { await manejar(req, res, url, rol); }
    catch (e) { return { status: e.status || 500, json: { error: e.message } }; }
    const texto = Buffer.concat(partes).toString();
    return { status: res.statusCode, ...(body ? { texto } : { json: JSON.parse(texto) }) };
  };
}

test('todas las zonas usan un lote por centroide y comparten 15 minutos de caché', async (t) => {
  const avanzar = tiempoSimulado(t);
  const abortar = t.mock.method(AbortSignal, 'timeout', AbortSignal.timeout);
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => loteSimulado(url));
  const datos = { ...territorio };
  const [clima, concurrente] = await Promise.all([climaZonas(datos), climaZonas(datos)]);
  assert.deepEqual(clima, concurrente);
  assert.equal(fetch.mock.callCount(), 1);
  const [url, opciones] = fetch.mock.calls[0].arguments;
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.equal(url.searchParams.get('forecast_hours'), '48');
  assert.equal(url.searchParams.get('timezone'), 'America/Bogota');
  assert.equal(url.searchParams.get('hourly'), 'precipitation,precipitation_probability,temperature_2m,wind_speed_10m,weather_code');
  assert.deepEqual([...url.searchParams.keys()].sort(), ['forecast_hours', 'hourly', 'latitude', 'longitude', 'timezone']);
  assert.equal(opciones.redirect, 'error');
  assert.equal(abortar.mock.calls[0].arguments[0], 10_000);
  assert.ok(opciones.signal instanceof AbortSignal);
  assert.equal(clima.fuente, 'open-meteo');
  assert.equal(clima.zonas.length, datos.plan.length);
  assert.deepEqual(url.searchParams.get('latitude').split(',').map(Number), clima.zonas.map((z) => z.centroide[1]));
  assert.deepEqual(url.searchParams.get('longitude').split(',').map(Number), clima.zonas.map((z) => z.centroide[0]));
  const z = clima.zonas.find((z) => z.id_zona === 'ZI-06');
  assert.equal(z.actual.hora, '2026-12-09T14:00');
  assert.equal(z.actual.lluvia_mm_h, 2);
  assert.equal(z.horas.length, 24);
  assert.equal(z.max_6h_mm_h, 15);
  assert.equal(z.max_24h_mm_h, 50);
  assert.equal(z.hora_pico, '2026-12-09T21:00');
  assert.equal(z.probabilidad_max_pct, 81);
  assert.equal(z.estado, 'alerta');
  avanzar(14 * 60_000);
  const siguiente = (await climaZonas(datos)).zonas.find((z) => z.id_zona === 'ZI-06');
  assert.equal(siguiente.actual.hora, '2026-12-09T15:00');
  assert.equal(siguiente.max_6h_mm_h, 50);
  assert.equal(fetch.mock.callCount(), 1);
  avanzar(60_000);
  await climaZonas(datos);
  assert.equal(fetch.mock.callCount(), 2);
});

test('estados en los límites de intensidad y probabilidad, con precedencia de alerta', () => {
  const zona = { id_zona: 'ZI-01', umbral_mm_h: 25 };
  const serie = (mm, prob, observada = mm) => Array.from({ length: 25 }, (_, i) => ({
    hora: new Date(inicioLocal + i * HORA).toISOString().slice(0, 16), lluvia_mm_h: i ? mm : observada, probabilidad_pct: prob,
  }));
  for (const [lluvia, prob, estado] of [[17.49, 59, 'normal'], [17.5, 59, 'vigilancia'], [0, 60, 'vigilancia'], [25, 60, 'alerta']]) {
    assert.equal(resumirClima(zona, serie(lluvia, prob), 'open-meteo', '', FECHA).estado, estado);
  }
  assert.equal(resumirClima({ ...zona, umbral_mm_h: null }, serie(100, 59), 'open-meteo', '', FECHA).estado, 'normal');
  // La lluvia observada en la hora actual también cuenta, aunque el pronóstico baje.
  assert.equal(resumirClima(zona, serie(0, 10, 30), 'open-meteo', '', FECHA).estado, 'alerta');
});

test('sin red: usa la última respuesta real guardada, marcada desactualizada; sin ninguna, CLIMA_SIN_DATOS', async (t) => {
  const avanzar = tiempoSimulado(t);
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Sin internet'); });
  // Sin ninguna respuesta real guardada: error, nunca datos de muestra.
  await assert.rejects(climaZonas({ ...territorio }), (e) => e.status === 503 && e.detalles?.codigo === 'CLIMA_SIN_DATOS');
  await assert.rejects(alertasLluviaReal({ ...territorio }), (e) => e.detalles?.codigo === 'CLIMA_SIN_DATOS');
  // Una respuesta real queda guardada en disco.
  fetch.mock.mockImplementation(async (url) => loteSimulado(url));
  const real = await climaZonas({ ...territorio });
  assert.equal(real.desactualizado, false);
  const guardado = JSON.parse(fs.readFileSync(process.env.CLIMA_ARCHIVO, 'utf8'));
  assert.equal(guardado.fuente, 'open-meteo');
  assert.equal(guardado.actualizado_en, real.actualizado_en);
  // Se cae la red (o llega un lote inválido): se usa el último dato real con su hora.
  avanzar(2 * HORA);
  for (const fallo of [async () => { throw new Error('Sin internet'); }, async () => Response.json([{ hourly: {} }])]) {
    fetch.mock.mockImplementation(fallo);
    const viejo = await climaZonas({ ...territorio });
    assert.equal(viejo.fuente, 'open-meteo');
    assert.equal(viejo.desactualizado, true);
    assert.equal(viejo.actualizado_en, real.actualizado_en);
    assert.ok(viejo.zonas.every((z) => z.desactualizado && z.fuente === 'open-meteo' && z.texto.includes('pronóstico guardado')));
    assert.deepEqual(viejo.zonas.find((z) => z.id_zona === 'ZI-06').actual, real.zonas.find((z) => z.id_zona === 'ZI-06').actual);
  }
  // Un archivo de otro territorio (otros centroides) no se usa.
  const otro = { ...territorio, zonas: { ...territorio.zonas, features: territorio.zonas.features.filter((f) => f.properties?.id_zona !== 'ZI-06') } };
  await assert.rejects(climaZonas(otro), (e) => e.detalles?.codigo === 'CLIMA_SIN_DATOS');
});

test('la alerta por lluvia usa la lluvia real observada y pronosticada', async (t) => {
  tiempoSimulado(t);
  t.mock.method(globalThis, 'fetch', async (url) => loteSimulado(url));
  const filas = await alertasLluviaReal({ ...territorio });
  assert.equal(filas.length, territorio.plan.length);
  const zi06 = filas.find((f) => f.id_zona === 'ZI-06');
  assert.equal(zi06.fuente, 'open-meteo');
  assert.equal(zi06.estacion, 'open-meteo');
  assert.equal(zi06.fecha_hora, '2026-12-09 14:00');
  assert.equal(zi06.lluvia_mm_h, 2);
  assert.equal(zi06.en_alerta, true, 'el pronóstico de 50 mm/h supera el umbral');
  assert.equal(zi06.pronostico.max_24h_mm_h, 50);
  assert.ok(filas.filter((f) => f.umbral === null).every((f) => !f.en_alerta));
  assert.doesNotMatch(JSON.stringify(filas), /centroide|INM-|HOG-/i);
});

test('rutas de clima, privacidad, contrato anterior, servicios y chat comparten el lote', async (t) => {
  tiempoSimulado(t);
  const fetch = t.mock.method(globalThis, 'fetch', async (url) => loteSimulado(url));
  const datos = { ...territorio };
  const pedir = cliente(datos);
  assert.equal((await pedir('/api/clima/zonas')).status, 403);
  assert.equal((await pedir('/api/publico/clima')).status, 400);
  assert.equal(fetch.mock.callCount(), 0);
  const campo = await pedir('/api/clima/zonas', 'campo');
  assert.equal(campo.status, 200);
  assert.ok(campo.json.zonas.every((z) => z.centroide?.length === 2));
  assert.deepEqual(await pedir('/api/clima/zonas', 'funcionario'), campo);
  const publico = await pedir('/api/publico/clima?barrio=Las%20Garzas');
  assert.equal(publico.status, 200);
  assert.deepEqual(publico.json.zonas.map((z) => z.id_zona).sort(), ['ZF-02', 'ZI-07']);
  assert.doesNotMatch(JSON.stringify(publico.json), /INM-|HOG-|centroide|coordinates|telefon|latitud|longitud/i);
  assert.equal((await pedir('/api/publico/clima?zona=zi-06')).json.zonas.length, 1);
  assert.equal((await pedir('/api/publico/clima?barrio=No%20existe')).status, 404);
  const alertas = await pedir('/api/alertas/lluvia?fecha_hora=2026-09-01%2000:00');
  assert.deepEqual(alertas.json.map(({ pronostico, ...fila }) => fila), alertasLluvia(datos, '2026-09-01 00:00'));
  assert.ok(alertas.json.every((f) => f.fuente === 'historico_reto' && f.etiqueta_fuente === 'Histórico del reto'));
  assert.equal(alertas.json.find((z) => z.id_zona === 'ZI-06').pronostico.estado, 'alerta');
  assert.doesNotMatch(JSON.stringify(alertas.json), /centroide|INM-|HOG-/i);
  const vigente = await pedir('/api/alertas/lluvia');
  assert.ok(vigente.json.every((f) => f.fuente === 'open-meteo'));
  assert.deepEqual(vigente.json.map((f) => f.id_zona).sort(), datos.plan.map((z) => z.id_zona).sort());
  const servicios = (await pedir('/api/servicios', 'funcionario')).json.adaptadores.find((a) => a.id === 'open_meteo');
  assert.equal(servicios.estado, 'conectado');
  assert.equal(servicios.fuente, 'open-meteo');
  assert.equal(servicios.actualizado_en, campo.json.actualizado_en);
  for (const pregunta of ['¿Va a llover fuerte en Las Garzas?', '/clima Las Garzas']) {
    const chat = await pedir('/api/chat', 'publico', { messages: [{ role: 'user', content: pregunta }] });
    assert.equal(chat.status, 200);
    assert.match(chat.texto, /Open-Meteo/);
    assert.match(chat.texto, /Las Garzas/);
    assert.match(chat.texto, /50 mm\/h/);
    assert.doesNotMatch(chat.texto, /INM-|HOG-|centroide/i);
  }
  assert.equal(fetch.mock.callCount(), 1);
});

test('CAP, estado público y /lluvia del chat usan Open-Meteo y el umbral vigente del agente', async (t) => {
  tiempoSimulado(t);
  reiniciarFlujos();
  t.mock.method(globalThis, 'fetch', async (url) => loteSimulado(url));
  const datos = { ...territorio };
  const pedir = cliente(datos);

  const url = new URL('/api/alertas/lluvia/cap', 'http://localhost');
  const manejar = crearRutas(datos);
  let xml = '';
  const res = new Writable({ write(c, _e, done) { xml += c; done(); } });
  res.statusCode = 200; res.setHeader = () => {}; res.writeHead = (s) => { res.statusCode = s; };
  await manejar({ method: 'GET', headers: {}, on() { return this; } }, res, url, 'publico');
  assert.equal(res.statusCode, 200);
  assert.match(xml, /<status>Actual<\/status>/);
  assert.match(xml, /Open-Meteo/);
  assert.match(xml, /<info>/, 'con 50 mm/h pronosticados hay zonas en alerta');
  assert.doesNotMatch(xml, /INM-|HOG-|simulación con datos sintéticos/);

  const estado = await pedir('/api/publico/estado');
  assert.equal(estado.json.fuente, 'open-meteo');
  assert.ok(estado.json.zonas_en_alerta.length > 0);
  assert.ok(estado.json.zonas_en_alerta_pico.length > 0, 'la simulación del día de más lluvia sigue disponible');

  const chat = await pedir('/api/chat', 'funcionario', { messages: [{ role: 'user', content: '/lluvia' }] });
  assert.match(chat.texto, /Open-Meteo/);
  assert.doesNotMatch(chat.texto, /estaciones de lluvia/);

  // Prevención sube el umbral de todas las zonas a 100 mm/h en Configuración → Agente: ninguna queda en alerta.
  const f = await obtenerFlujo('alerta-lluvia');
  const { version, actualizado, actualizado_por, ...resto } = f; // eslint-disable-line no-unused-vars
  await guardarFlujo('alerta-lluvia', { ...resto, condiciones: { ...f.condiciones, umbral: { ...f.condiciones.umbral, modo: 'global', global_mm_h: 100 } }, version }, { usuario: 'prueba', rol: 'funcionario' }, datos);
  const estado2 = await pedir('/api/publico/estado');
  assert.deepEqual(estado2.json.zonas_en_alerta, []);
  const barrio = await pedir('/api/publico/barrio?nombre=Las%20Garzas');
  assert.ok(barrio.json.zonas.filter((z) => z.lluvia).every((z) => z.lluvia.umbral_mm_h === 100 && !z.lluvia.en_alerta));
  assert.equal(barrio.json.lluvia_fuente, 'open-meteo');
});

test('sin ningún dato de clima: CAP responde CLIMA_SIN_DATOS, la portada lo dice y el chat no inventa lluvia', async (t) => {
  tiempoSimulado(t);
  reiniciarFlujos();
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Sin internet'); });
  const datos = { ...territorio };
  const pedir = cliente(datos);
  const cap = await pedir('/api/alertas/lluvia/cap');
  assert.equal(cap.status, 503);
  const estado = await pedir('/api/publico/estado');
  assert.equal(estado.json.codigo, 'CLIMA_SIN_DATOS');
  assert.deepEqual(estado.json.zonas_en_alerta, []);
  const barrio = await pedir('/api/publico/barrio?nombre=Las%20Garzas');
  assert.equal(barrio.json.lluvia_codigo, 'CLIMA_SIN_DATOS');
  assert.ok(barrio.json.zonas.every((z) => z.lluvia === null));
  const chat = await pedir('/api/chat', 'publico', { messages: [{ role: 'user', content: '/lluvia' }] });
  assert.match(chat.texto, /CLIMA_SIN_DATOS/);
  assert.match(chat.texto, /123/);
});
