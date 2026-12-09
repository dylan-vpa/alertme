// Datos abiertos de datos.gov.co con fetch simulado: nunca se consulta el portal real en las pruebas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crearClienteSoda, urlSoda } from '../server/datos_abiertos/socrata.js';
import { FUENTES, fijarClienteSoda, resumenDatosAbiertos, estadoDatosAbiertos } from '../server/datos_abiertos/index.js';
import { hace48Horas } from '../server/datos_abiertos/fuentes/ideam.js';
import { explicarDatosAbiertos, detectarIntencion } from '../server/api/chat.js';
import { crearRutas } from '../server/api/rutas.js';

process.env.AGENTE_ARCHIVO = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'agente-da-')), 'flujos.json');
const directorio = () => fs.mkdtempSync(path.join(os.tmpdir(), 'datos-abiertos-'));
const ACTUALIZADO = 1_762_444_264; // rowsUpdatedAt de /api/views (segundos)

// Respuestas con la forma real de cada conjunto (tomadas de consultas al portal el 9 de diciembre de 2026).
function portalSimulado({ fallar = new Set(), vacio = new Set() } = {}) {
  const pedidos = [];
  const fetch = async (url, opciones) => {
    pedidos.push({ url: new URL(url), opciones });
    const u = new URL(url);
    const id = u.pathname.match(/([a-z0-9]{4}-[a-z0-9]{4})\.json$/)?.[1];
    if (fallar.has(id)) throw new Error('sin red');
    if (u.pathname.startsWith('/api/views/')) return Response.json({ rowsUpdatedAt: ACTUALIZADO });
    if (vacio.has(id)) return Response.json([]);
    const filas = {
      'gdxc-w37w': [{ dpto: 'ATLÁNTICO', nom_mpio: 'BARRANQUILLA' }],
      'hq2v-5umk': [
        { grupo: 'A', encuestas: '772', personas: '91293.54', corte: 'SIV_2022' },
        { grupo: 'B', encuestas: '1251', personas: '237938.69', corte: 'SIV_2022' },
        { grupo: 'C', encuestas: '1123', personas: '244741.43', corte: 'SIV_2022' },
        { grupo: 'D', encuestas: '324', personas: '73670.23', corte: 'SIV_2022' },
      ],
      '3rqn-95jx': [
        { c_digo_municipio: '08001', rea: 'Total', _2025: '428610', _2026: '439319', _2035: '530393' },
        { c_digo_municipio: '08001', rea: 'Cabecera', _2025: '427447', _2026: '438156', _2035: '529000' },
      ],
      'nudc-7mev': [{ a_o: '2024', poblaci_n_5_16: '240304', tasa_matriculaci_n_5_16: '96.84' }],
      '2343-nuqp': [{ evento: 'CRECIENTE SUBITA', total: '1' }, { evento: 'INUNDACION', total: '3' }],
      '57sv-p2fu': [{ lecturas: '161', estaciones: '3', maximo_mm: '4.2', ultima_observacion: '2026-12-09T16:30:00.000' }],
      'hp9r-jxuu': [{ estado: 'Activa', total: '24' }, { estado: 'Suspendida', total: '44' }],
    }[id];
    return Response.json(filas ?? []);
  };
  return { fetch, pedidos };
}

const datos = { territorio: { divipola: '08001', municipio: 'Barranquilla' }, inmuebles: [], hogares: [], plan: [], zonas: { features: [] } };

test('cliente SODA: solo www.datos.gov.co por HTTPS, GET sin cuerpo, token opcional y caché en disco', async (t) => {
  assert.throws(() => urlSoda('../etc'), /inválido/);
  assert.equal(urlSoda('hq2v-5umk'), 'https://www.datos.gov.co/resource/hq2v-5umk.json');
  const { fetch, pedidos } = portalSimulado();
  const dir = directorio();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const anterior = process.env.SOCRATA_APP_TOKEN;
  process.env.SOCRATA_APP_TOKEN = 'token-de-prueba';
  t.after(() => anterior === undefined ? delete process.env.SOCRATA_APP_TOKEN : process.env.SOCRATA_APP_TOKEN = anterior);
  const consultar = crearClienteSoda({ fetch, directorio: dir });
  const pedir = () => consultar({ id: 'nudc-7mev', parametros: { where: "c_digo_municipio = '08001'" }, interpretar: (f) => f.length });
  const primera = await pedir();
  assert.equal(primera.origen, 'portal');
  assert.equal(primera.actualizado_en, new Date(ACTUALIZADO * 1000).toISOString());
  for (const { url, opciones } of pedidos) {
    assert.equal(url.origin, 'https://www.datos.gov.co');
    assert.equal(opciones.body, undefined);
    assert.equal(opciones.redirect, 'error');
    assert.equal(opciones.headers['X-App-Token'], 'token-de-prueba');
    assert.ok(opciones.signal instanceof AbortSignal);
  }
  const n = pedidos.length;
  assert.equal((await pedir()).origen, 'cache');
  assert.equal(pedidos.length, n, 'la segunda consulta sale de la caché');
  // En disco solo queda el resultado agregado que devuelve el conector.
  const [archivo] = fs.readdirSync(dir);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, archivo), 'utf8')).datos, 1);
});

test('sin red: copia vencida marcada; sin copia, «sin respuesta» y nada inventado', async (t) => {
  let ahora = Date.parse('2026-12-09T20:00:00Z');
  const dir = directorio();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sano = portalSimulado();
  const pedir = (fetch) => crearClienteSoda({ fetch, directorio: dir, ahora: () => ahora })({
    id: 'nudc-7mev', parametros: { limit: 1 }, interpretar: (f) => f.length, ttlMs: 1000 });
  await pedir(sano.fetch);
  ahora += 5000;
  const caido = portalSimulado({ fallar: new Set(['nudc-7mev']) });
  const vencida = await pedir(caido.fetch);
  assert.equal(vencida.origen, 'cache_vencida');
  assert.equal(vencida.datos, 1);
  const otra = crearClienteSoda({ fetch: caido.fetch, directorio: directorio() });
  const nada = await otra({ id: 'nudc-7mev', parametros: { limit: 1 }, interpretar: (f) => f.length });
  assert.equal(nada.origen, null);
  assert.equal(nada.datos, null);
});

test('cada fuente filtra por el DIVIPOLA del territorio y resume sin filas de personas', async (t) => {
  const { fetch, pedidos } = portalSimulado({ fallar: new Set(['57sv-p2fu']), vacio: new Set(['2343-nuqp']) });
  const dir = directorio();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fijarClienteSoda(crearClienteSoda({ fetch, directorio: dir }));
  const r = await resumenDatosAbiertos({ territorio: { divipola: '13001', municipio: 'Cartagena' } });
  const filtros = pedidos.map(({ url }) => url.searchParams.get('$where') ?? '').filter(Boolean);
  assert.ok(filtros.some((w) => w.includes("cod_mpio = '13001'")), 'Sisbén y DIVIPOLA usan el código del territorio');
  assert.ok(filtros.some((w) => w.includes('= 13001')), 'UNGRD usa el código numérico');
  assert.ok(!filtros.some((w) => w.includes('08001')), 'nada queda fijo en Barranquilla');
  // El Sisbén siempre se pide agrupado: el portal devuelve conteos, nunca filas.
  const sisben = pedidos.find(({ url }) => url.pathname.endsWith('hq2v-5umk.json'));
  assert.equal(sisben.url.searchParams.get('$group'), 'grupo');
  const porId = Object.fromEntries(r.fuentes.map((f) => [f.id, f]));
  assert.equal(porId.dnp_sisben_grupos.estado, 'en_uso');
  assert.deepEqual(porId.dnp_sisben_grupos.datos.por_grupo.map((g) => g.pct), [14.1, 36.7, 37.8, 11.4]);
  assert.equal(porId.dane_viviendas.datos.viviendas_anio_final, 530393);
  assert.equal(porId.ungrd_emergencias.estado, 'sin_datos');
  assert.equal(porId.ideam_precipitacion.estado, 'sin_respuesta');
  assert.equal(porId.ideam_precipitacion.datos, null);
  assert.deepEqual(r.convenio.map((c) => [c.id, c.estado]), [['sisben_nominal', 'requiere_convenio'], ['catastro_predio', 'requiere_convenio']]);
  // Configuración → Servicios ve el último estado sin volver a consultar.
  const n = pedidos.length;
  const estados = Object.fromEntries(estadoDatosAbiertos().map((f) => [f.id, f.estado]));
  assert.equal(pedidos.length, n);
  assert.equal(estados.ideam_precipitacion, 'sin_respuesta');
  assert.equal(estados.catastro_predio, 'requiere_convenio');
  assert.ok(estadoDatosAbiertos().every((f) => !('datos' in f)));
});

test('la lluvia del IDEAM usa un corte en hora de Colombia, redondeado a la hora', () => {
  assert.equal(hace48Horas(Date.parse('2026-12-09T22:41:00Z')), '2026-12-07T17:00:00');
});

test('GET /api/datos-abiertos solo para Prevención; el chat cita fuente y fecha', async (t) => {
  const { fetch } = portalSimulado();
  const dir = directorio();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fijarClienteSoda(crearClienteSoda({ fetch, directorio: dir }));
  const manejar = crearRutas(datos);
  const pedir = async (ruta, rol) => {
    const req = { method: 'GET', headers: {}, on() { return this; } };
    const partes = [];
    const res = new Writable({ write(c, _e, fin) { partes.push(c); fin(); } });
    res.statusCode = 200;
    res.setHeader = res.setHeaders = () => {};
    res.writeHead = (s) => { res.statusCode = s; res.headersSent = true; };
    try { await manejar(req, res, new URL(ruta, 'http://localhost'), rol); }
    catch (e) { return { status: e.status || 500 }; }
    return { status: res.statusCode, json: JSON.parse(Buffer.concat(partes).toString()) };
  };
  for (const rol of ['publico', 'campo']) {
    assert.equal((await pedir('/api/datos-abiertos', rol)).status, 403);
    assert.equal((await pedir('/api/datos-abiertos/dnp_sisben_grupos', rol)).status, 403);
  }
  const todo = await pedir('/api/datos-abiertos', 'funcionario');
  assert.equal(todo.status, 200);
  assert.equal(todo.json.fuentes.length, FUENTES.length);
  assert.ok(todo.json.fuentes.every((f) => f.url.startsWith('https://www.datos.gov.co/d/') && f.licencia));
  assert.equal((await pedir('/api/datos-abiertos/catastro_predio', 'funcionario')).json.estado, 'requiere_convenio');
  assert.equal((await pedir('/api/datos-abiertos/inventada', 'funcionario')).status, 404);

  const idx = { alias: [], barrios: [], primeraDe: new Map() };
  assert.equal(detectarIntencion('¿Qué dicen los datos abiertos del municipio?', idx, 'funcionario').intencion, 'datos_abiertos');
  assert.notEqual(detectarIntencion('datos abiertos', idx, 'publico')?.intencion, 'datos_abiertos');
  const texto = explicarDatosAbiertos(todo.json);
  assert.match(texto, /Sisbén IV .*grupo A 14,1 %/);
  assert.match(texto, /conjunto hq2v-5umk, actualizado el \d{1,2} de \w+ de \d{4}/);
  assert.match(texto, /Requieren convenio: sisbén iv nominal/);
});
