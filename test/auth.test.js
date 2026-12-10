// Login, sesiones, roles y administración de usuarios (node --test). Levanta el servidor real con IA=off
// sobre una base SQLite temporal sembrada con las credenciales de prueba de test/fixtures/auth-prueba.json.
import net from 'node:net';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { abrirAlmacen } from '../server/auth/almacen.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const F = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/auth-prueba.json'), 'utf8'));
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-auth-'));
const DB = path.join(DIR, 'auth.db');
const RE_INMUEBLE = /INM-\d{3,5}|HOG-\d+|id_hogar|telefono/i;

const servidores = [];
// Puerto libre al azar: con puertos fijos, dos `npm test` a la vez (otras sesiones o worktrees) chocan entre sí.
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
    env: { ...process.env, APP_HOST: '', PORT: String(port), IA: 'off', AUTH_DB: DB, DEMO: '', AUTH_DEMO: '', ADMIN_USUARIO: '', ADMIN_CLAVE: '', CONV_DB: path.join(DIR, 'conv.db'), NOTIF_DB: path.join(DIR, 'bitacora.db'), MONITOREO: 'off', ...env },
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
  for (const u of [F.admin, F.prevencion, F.campo, F.bloqueo]) await a.crear(u);
  a.cerrar();
  [BASE, DEMO] = await Promise.all([levantar(await puertoLibre()), levantar(await puertoLibre(), { DEMO: '1' })]);
});
after(async () => {
  await Promise.all(servidores.map((p) => new Promise((ok) => { p.once('exit', ok); p.kill(); })));
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch {}
});

/** Cliente con su propio frasco de cookies (como un navegador). */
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
      const [kv, ...attrs] = c.split(';');
      const [k, v] = kv.split('=');
      if (attrs.some((a) => /max-age=0/i.test(a.trim())) || v === '') delete jar[k.trim()]; else jar[k.trim()] = v;
    }
    const texto = await r.text();
    let json; try { json = JSON.parse(texto); } catch {}
    return { status: r.status, json, texto, headers: r.headers, cookies: r.headers.getSetCookie() };
  };
  return {
    jar, pedir,
    login: (u, clave = u.clave) => pedir('/api/auth/login', { method: 'POST', body: { usuario: u.usuario, clave } }),
  };
}

// ---------- login
test('login correcto: cookie httpOnly + SameSite=Lax, rol desde la sesión', async () => {
  const c = cliente();
  const r = await c.login(F.prevencion);
  assert.equal(r.status, 200);
  assert.equal(r.json.autenticado, true);
  assert.equal(r.json.usuario.rol, 'prevencion');
  assert.equal(r.json.rol, 'funcionario');
  assert.equal(r.json.usuario.hash, undefined, 'nunca devuelve el hash');
  const ses = r.cookies.find((x) => x.startsWith('tp_sesion='));
  assert.match(ses, /HttpOnly/i);
  assert.match(ses, /SameSite=Lax/i);
  assert.match(ses, /Path=\//);
  assert.match(ses, /Max-Age=\d+/);
  const yo = await c.pedir('/api/auth/yo');
  assert.equal(yo.json.usuario.usuario, F.prevencion.usuario);
  assert.equal(yo.headers.get('x-rol-efectivo'), 'funcionario');
});

test('login incorrecto: 401 con el mismo mensaje si la clave falla o el usuario no existe', async () => {
  const c = cliente();
  const a = await c.login(F.campo, 'clave-equivocada-123');
  const b = await c.login({ usuario: 'no.existe' }, 'lo-que-sea-12345');
  assert.equal(a.status, 401);
  assert.equal(b.status, 401);
  assert.equal(a.json.error, b.json.error);
  assert.equal(c.jar.tp_sesion, undefined);
  assert.equal((await c.pedir('/api/auth/yo')).json.autenticado, false);
});

test('límite de intentos: tras 5 fallos responde 429 aunque la clave sea correcta', async () => {
  const c = cliente();
  for (let i = 0; i < 5; i++) assert.equal((await c.login(F.bloqueo, `mala-${i}-xxxxxxxx`)).status, 401);
  const r = await c.login(F.bloqueo);
  assert.equal(r.status, 429);
  assert.ok(r.headers.get('retry-after'));
});

// ---------- permisos por rol
test('permisos: campo ve inmuebles sin hogares; prevención ve hogares; usuarios solo admin', async () => {
  const campo = cliente(), prev = cliente(), admin = cliente(), anon = cliente();
  await Promise.all([campo.login(F.campo), prev.login(F.prevencion), admin.login(F.admin)]);

  const inm = await campo.pedir('/api/inmuebles');
  assert.equal(inm.status, 200);
  assert.ok(inm.json.length > 0);
  assert.ok(inm.json.every((x) => x.hogares === undefined && x.telefono_enmascarado === undefined));
  assert.equal((await campo.pedir('/api/hogares')).status, 403);
  assert.equal((await campo.pedir('/api/servicios')).status, 403);

  assert.equal((await prev.pedir('/api/hogares')).status, 200);
  assert.equal((await admin.pedir('/api/hogares')).status, 200, 'admin ve lo mismo que prevención');

  assert.equal((await anon.pedir('/api/usuarios')).status, 401);
  assert.equal((await campo.pedir('/api/usuarios')).status, 403);
  assert.equal((await prev.pedir('/api/usuarios')).status, 403);
  assert.equal((await prev.pedir('/api/auditoria')).status, 403);
  const lista = await admin.pedir('/api/usuarios');
  assert.equal(lista.status, 200);
  assert.ok(lista.json.some((u) => u.usuario === F.campo.usuario));
  assert.ok(lista.json.every((u) => u.hash === undefined));
});

test('sin sesión y sin modo demo, X-Rol no sube privilegios', async () => {
  const anon = cliente();
  for (const rol of ['funcionario', 'campo', 'admin']) {
    const r = await anon.pedir('/api/inmuebles', { headers: { 'X-Rol': rol } });
    assert.equal(r.status, 403);
    assert.equal(r.headers.get('x-rol-efectivo'), 'publico');
  }
});

test('modo demo (DEMO=1): X-Rol cambia de rol sin login, pero nunca da admin', async () => {
  const d = cliente(DEMO);
  assert.equal((await d.pedir('/api/auth/yo')).json.demo, true);
  assert.equal((await d.pedir('/api/hogares', { headers: { 'X-Rol': 'funcionario' } })).status, 200);
  assert.equal((await d.pedir('/api/hogares', { headers: { 'X-Rol': 'campo' } })).status, 403);
  assert.equal((await d.pedir('/api/inmuebles')).status, 403, 'sin X-Rol sigue siendo público');
  assert.equal((await d.pedir('/api/usuarios', { headers: { 'X-Rol': 'admin' } })).status, 401);
});

// ---------- sesión vencida
test('sesión vencida: 401 y borra la cookie; luego queda como público', async () => {
  const c = cliente();
  await c.login(F.campo);
  assert.equal((await c.pedir('/api/inmuebles')).status, 200);
  const db = new DatabaseSync(DB);
  db.prepare(`UPDATE sesiones SET expira_en = 0 WHERE usuario_id = (SELECT id FROM usuarios WHERE usuario = ?)`).run(F.campo.usuario);
  db.close();
  const r = await c.pedir('/api/inmuebles');
  assert.equal(r.status, 401);
  assert.equal(r.json.sesion_vencida, true);
  assert.ok(r.cookies.some((x) => /^tp_sesion=;/.test(x) && /Max-Age=0/i.test(x)));
  assert.equal((await c.pedir('/api/zonas')).status, 200, 'sin cookie vuelve a ser público');
  assert.equal((await c.pedir('/api/inmuebles')).status, 403);
});

test('cerrar sesión invalida el token en el servidor', async () => {
  const c = cliente();
  await c.login(F.prevencion);
  const robado = c.jar.tp_sesion;
  assert.equal((await c.pedir('/api/auth/logout', { method: 'POST' })).status, 200);
  const r = await fetch(`${BASE}/api/hogares`, { headers: { Cookie: `tp_sesion=${robado}` } });
  assert.equal(r.status, 401);
});

// ---------- CSRF
test('CSRF: con sesión, una mutación sin X-CSRF o de otro origen da 403', async () => {
  const c = cliente();
  await c.login(F.campo);
  const visita = { id_inmueble: 'INM-00001' };
  const sin = await c.pedir('/api/visitas', { method: 'POST', body: visita, headers: { 'X-CSRF': '' } });
  assert.equal(sin.status, 403);
  assert.match(sin.json.error, /CSRF/);
  const otro = await c.pedir('/api/visitas', { method: 'POST', body: visita, headers: { Origin: 'https://sitio-malo.example' } });
  assert.equal(otro.status, 403);
  // Con el token pasa el filtro (la ruta valida la visita y responde lo suyo, no 403).
  const con = await c.pedir('/api/visitas', { method: 'POST', body: {} });
  assert.notEqual(con.status, 403);
});

// ---------- administración
test('admin: crear, primer ingreso con clave temporal, editar rol, desactivar, resetear y auditoría', async () => {
  const admin = cliente();
  await admin.login(F.admin);
  const creado = await admin.pedir('/api/usuarios', { method: 'POST', body: { usuario: 'Nuevo.Campo', nombre: 'Nuevo de campo', rol: 'campo' } });
  assert.equal(creado.status, 201);
  assert.equal(creado.json.usuario.usuario, 'nuevo.campo');
  assert.equal(creado.json.usuario.debe_cambiar, true);
  const temporal = creado.json.clave_temporal;
  assert.ok(temporal.length >= 16);
  assert.equal((await admin.pedir('/api/usuarios', { method: 'POST', body: { usuario: 'nuevo.campo', rol: 'campo' } })).status, 409);
  assert.equal((await admin.pedir('/api/usuarios', { method: 'POST', body: { usuario: 'x', rol: 'campo' } })).status, 400);
  assert.equal((await admin.pedir('/api/usuarios', { method: 'POST', body: { usuario: 'otro.rol', rol: 'superusuario' } })).status, 400);

  // Primer ingreso: mientras no cambie la clave temporal, solo ve lo público.
  const nuevo = cliente();
  const l = await nuevo.login({ usuario: 'nuevo.campo' }, temporal);
  assert.equal(l.json.debe_cambiar, true);
  assert.equal(l.json.rol, 'publico');
  assert.equal((await nuevo.pedir('/api/inmuebles')).status, 403);
  assert.equal((await nuevo.pedir('/api/auth/clave', { method: 'POST', body: { actual: temporal, nueva: 'corta' } })).status, 400);
  const nuevaClave = `${temporal}-cambiada`;
  const cambio = await nuevo.pedir('/api/auth/clave', { method: 'POST', body: { actual: temporal, nueva: nuevaClave } });
  assert.equal(cambio.status, 200);
  assert.equal(cambio.json.rol, 'campo');
  assert.equal((await nuevo.pedir('/api/inmuebles')).status, 200);

  // Cambio de rol: cierra sus sesiones; al volver a entrar ya es prevención.
  const id = creado.json.usuario.id;
  const ed = await admin.pedir(`/api/usuarios/${id}`, { method: 'PATCH', body: { rol: 'prevencion' } });
  assert.equal(ed.status, 200);
  assert.equal(ed.json.rol, 'prevencion');
  assert.equal((await nuevo.pedir('/api/inmuebles')).status, 401);
  await nuevo.login({ usuario: 'nuevo.campo' }, nuevaClave);
  assert.equal((await nuevo.pedir('/api/hogares')).status, 200);

  // Desactivar: la sesión abierta muere y no puede volver a entrar.
  assert.equal((await admin.pedir(`/api/usuarios/${id}`, { method: 'PATCH', body: { activo: false } })).json.activo, false);
  assert.equal((await nuevo.pedir('/api/hogares')).status, 401);
  assert.equal((await nuevo.login({ usuario: 'nuevo.campo' }, nuevaClave)).status, 401);

  // Reactivar y resetear: la clave anterior deja de servir.
  await admin.pedir(`/api/usuarios/${id}`, { method: 'PATCH', body: { activo: true } });
  const rs = await admin.pedir(`/api/usuarios/${id}/reset`, { method: 'POST' });
  assert.equal(rs.status, 200);
  assert.notEqual(rs.json.clave_temporal, temporal);
  assert.equal((await nuevo.login({ usuario: 'nuevo.campo' }, nuevaClave)).status, 401);
  assert.equal((await nuevo.login({ usuario: 'nuevo.campo' }, rs.json.clave_temporal)).json.debe_cambiar, true);

  // El admin no puede quitarse su propio rol ni desactivarse.
  const yo = (await admin.pedir('/api/auth/yo')).json.usuario;
  assert.equal((await admin.pedir(`/api/usuarios/${yo.id}`, { method: 'PATCH', body: { activo: false } })).status, 400);
  assert.equal((await admin.pedir(`/api/usuarios/${yo.id}`, { method: 'PATCH', body: { rol: 'campo' } })).status, 400);

  // Auditoría: quién hizo qué y cuándo.
  const aud = (await admin.pedir('/api/auditoria')).json;
  const acciones = aud.filter((a) => a.objetivo === 'nuevo.campo').map((a) => a.accion);
  for (const a of ['usuario_creado', 'clave_cambiada', 'usuario_editado', 'usuario_desactivado', 'usuario_activado', 'clave_reseteada', 'login', 'login_fallido'])
    assert.ok(acciones.includes(a), `falta ${a} en la auditoría`);
  const creacion = aud.find((a) => a.accion === 'usuario_creado' && a.objetivo === 'nuevo.campo');
  assert.equal(creacion.actor, F.admin.usuario);
  assert.ok(!Number.isNaN(Date.parse(creacion.fecha)));
  assert.ok(!JSON.stringify(aud).includes(temporal), 'la auditoría nunca guarda claves');
});

// ---------- Ley 1581: el público nunca ve datos por inmueble u hogar
test('público (sin login): nunca recibe inmuebles, hogares ni ids de vivienda', async () => {
  const anon = cliente();
  for (const ruta of ['/api/inmuebles', '/api/inmuebles/INM-00001', '/api/hogares', '/api/visitas', '/api/visitas/pendientes', '/api/usuarios'])
    assert.ok([401, 403].includes((await anon.pedir(ruta)).status), ruta);
  for (const ruta of ['/api/zonas', '/api/plan', '/api/indicadores', '/api/agregados?por=zona', '/api/agregados?por=barrio', '/api/propagacion', '/api/calidad', '/api/auth/yo']) {
    const r = await anon.pedir(ruta);
    assert.equal(r.status, 200, ruta);
    assert.doesNotMatch(r.texto, RE_INMUEBLE, `${ruta} filtra datos por inmueble`);
  }
});

// ---------- base de conocimiento (permisos.js): rol y usuario desde la sesión
test('base de conocimiento: prevención y admin con sesión; campo y público no; el registro usa el usuario de la sesión', async () => {
  const { usuarioDe } = await import('../server/api/permisos.js');
  const campo = cliente(), prev = cliente(), anon = cliente();
  await Promise.all([campo.login(F.campo), prev.login(F.prevencion)]);
  assert.equal((await prev.pedir('/api/kb')).status, 200);
  assert.equal((await campo.pedir('/api/kb')).status, 403);
  assert.equal((await anon.pedir('/api/kb', { headers: { 'X-Rol': 'funcionario' } })).status, 403);
  // X-Usuario no suplanta al usuario de la sesión.
  const req = { headers: { 'x-usuario': 'otra.persona' }, usuario: { usuario: F.prevencion.usuario } };
  assert.equal(usuarioDe(req, 'funcionario').usuario, F.prevencion.usuario);
  assert.equal(usuarioDe({ headers: { 'x-usuario': 'jurado' } }, 'funcionario').usuario, 'jurado', 'sin sesión (modo demo) sigue igual');
});
