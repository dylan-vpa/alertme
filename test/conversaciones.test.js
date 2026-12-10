// Historial de conversaciones del Asistente (server/conversaciones): por usuario, con CSRF, y por rol en modo demo.
// Levanta el servidor real con IA=off sobre bases SQLite temporales.
import net from 'node:net';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrirAlmacen } from '../server/auth/almacen.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const F = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/auth-prueba.json'), 'utf8'));
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-conv-'));
const DB = path.join(DIR, 'auth.db');

const servidores = [];
async function puertoLibre() {
  const srv = net.createServer();
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const { port } = srv.address();
  await new Promise((ok) => srv.close(ok));
  return port;
}
async function levantar(port, env = {}) {
  const p = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, APP_HOST: '', PORT: String(port), IA: 'off', AUTH_DB: DB, CONV_DB: path.join(DIR, `conv-${port}.db`), DEMO: '', AUTH_DEMO: '', ADMIN_USUARIO: '', ADMIN_CLAVE: '', ...env },
  });
  let log = '';
  p.stdout.on('data', (d) => { log += d; });
  p.stderr.on('data', (d) => { log += d; });
  servidores.push(p);
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/api/estado`)).ok) return base; } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`El servidor no arrancó:\n${log}`);
}

let BASE, DEMO;
before(async () => {
  const a = abrirAlmacen(DB);
  for (const u of [F.prevencion, F.campo]) await a.crear(u);
  a.cerrar();
  [BASE, DEMO] = await Promise.all([levantar(await puertoLibre()), levantar(await puertoLibre(), { DEMO: '1' })]);
});
after(async () => {
  await Promise.all(servidores.map((p) => new Promise((ok) => { p.once('exit', ok); p.kill(); })));
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch {}
});

function cliente(base = BASE) {
  const jar = {};
  const pedir = async (ruta, { method = 'GET', body, headers = {} } = {}) => {
    const h = { ...headers };
    const cookies = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookies) h.Cookie = cookies;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (method !== 'GET' && jar.tp_csrf && !('X-CSRF' in h)) h['X-CSRF'] = decodeURIComponent(jar.tp_csrf);
    const r = await fetch(base + ruta, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) {
      const [kv] = c.split(';');
      const [k, v] = kv.split('=');
      if (v) jar[k.trim()] = v;
    }
    const texto = await r.text();
    let json; try { json = JSON.parse(texto); } catch {}
    return { status: r.status, json };
  };
  return { jar, pedir, login: (u) => pedir('/api/auth/login', { method: 'POST', body: { usuario: u.usuario, clave: u.clave } }) };
}

const MENSAJES = [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Plan para San Isidro' }] }];

test('sin sesión y fuera de demo: 401 (la app guarda en el navegador)', async () => {
  const c = cliente();
  assert.equal((await c.pedir('/api/conversaciones')).status, 401);
  assert.equal((await c.pedir('/api/conversaciones', { method: 'POST', body: {} })).status, 401);
});

test('crear, leer, renombrar, fijar, guardar mensajes y paneles, y borrar', async () => {
  const c = cliente();
  assert.equal((await c.login(F.prevencion)).status, 200);
  const r = await c.pedir('/api/conversaciones', { method: 'POST', body: { titulo: '  Plan   para San Isidro ', mensajes: MENSAJES } });
  assert.equal(r.status, 201);
  assert.equal(r.json.titulo, 'Plan para San Isidro');
  assert.deepEqual(r.json.mensajes, MENSAJES);
  const id = r.json.id;

  const l = await c.pedir('/api/conversaciones');
  assert.equal(l.status, 200);
  assert.equal(l.json.length, 1);
  assert.equal(l.json[0].n_mensajes, 1);
  assert.equal(l.json[0].mensajes, undefined, 'la lista no trae los mensajes');

  const p = await c.pedir(`/api/conversaciones/${id}`, { method: 'PATCH', body: { titulo: 'San Isidro', fijada: true, paneles: [{ id: 'plan', params: { zona: 'ZI-06', malo: { x: 1 } } }, { nada: 1 }] } });
  assert.equal(p.status, 200);
  assert.equal(p.json.titulo, 'San Isidro');
  assert.equal(p.json.fijada, true);
  assert.deepEqual(p.json.paneles, [{ id: 'plan', params: { zona: 'ZI-06' } }], 'solo paneles válidos y parámetros simples');

  assert.equal((await c.pedir(`/api/conversaciones/${id}`, { method: 'PATCH', body: { titulo: '   ' } })).status, 400);
  assert.equal((await c.pedir(`/api/conversaciones/${id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await c.pedir(`/api/conversaciones/${id}`)).status, 404);
});

test('mutaciones sin token CSRF: 403', async () => {
  const c = cliente();
  await c.login(F.prevencion);
  const r = await c.pedir('/api/conversaciones', { method: 'POST', body: {}, headers: { 'X-CSRF': 'otro' } });
  assert.equal(r.status, 403);
});

test('un usuario no ve ni toca las conversaciones de otro', async () => {
  const a = cliente(), b = cliente();
  await a.login(F.prevencion); await b.login(F.campo);
  const { json } = await a.pedir('/api/conversaciones', { method: 'POST', body: { titulo: 'Privada' } });
  assert.equal((await b.pedir(`/api/conversaciones/${json.id}`)).status, 404);
  assert.equal((await b.pedir(`/api/conversaciones/${json.id}`, { method: 'PATCH', body: { titulo: 'x' } })).status, 404);
  assert.equal((await b.pedir(`/api/conversaciones/${json.id}`, { method: 'DELETE' })).status, 404);
  assert.ok(!(await b.pedir('/api/conversaciones')).json.some((x) => x.id === json.id));
  assert.equal((await a.pedir(`/api/conversaciones/${json.id}`)).status, 200);
});

test('modo demo: cada rol tiene su propio historial', async () => {
  const c = cliente(DEMO);
  const f = { headers: { 'X-Rol': 'funcionario' } }, p = { headers: { 'X-Rol': 'publico' } };
  const r = await c.pedir('/api/conversaciones', { method: 'POST', body: { titulo: 'De prevención' }, ...f });
  assert.equal(r.status, 201);
  assert.equal((await c.pedir('/api/conversaciones', p)).json.length, 0, 'ciudadanía no ve lo de prevención');
  assert.equal((await c.pedir(`/api/conversaciones/${r.json.id}`, p)).status, 404);
  assert.equal((await c.pedir('/api/conversaciones', f)).json.length, 1);
});

test('id inválido: 404 sin tocar la base', async () => {
  const c = cliente();
  await c.login(F.prevencion);
  assert.equal((await c.pedir("/api/conversaciones/'%20OR%201=1")).status, 404);
});
