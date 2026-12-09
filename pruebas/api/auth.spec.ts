// Login y administración de usuarios (server/auth): sesión por cookie, CSRF en mutaciones, clave temporal,
// roles admin / prevencion / campo, desactivación inmediata y auditoría. Usa el admin de prueba que crea el
// servidor de la suite (base de usuarios temporal de cada corrida); contra TP_URL se omite.
import { test, expect } from '@playwright/test';
import { ADMIN, CON_LOGIN, entrar, cambiarClave, sesionAdmin, crearUsuario, H, type Sesion } from '../utiles';

test.skip(!CON_LOGIN, 'requiere el servidor de la suite (admin de prueba)');
test.describe.configure({ mode: 'serial' });

const NUEVA = 'clave-propia-e2e-0003';
let admin: Sesion;
let base: string;

test.beforeAll(async ({}, info) => { base = info.project.use.baseURL!; admin = await sesionAdmin(base); });
test.afterAll(async () => { await admin?.ctx.dispose(); });

test('sin sesión: rol público, rutas protegidas cerradas', async ({ request }) => {
  const yo = await (await request.get('/api/auth/yo')).json();
  expect(yo).toEqual(expect.objectContaining({ autenticado: false, usuario: null, rol: 'publico', demo: true, admin: false }));
  expect((await request.get('/api/inmuebles')).status(), 'sin X-Rol ni sesión').toBe(403);
  expect((await request.get('/api/usuarios')).status()).toBe(401);
  expect((await request.get('/api/auditoria')).status()).toBe(401);
  expect((await request.post('/api/usuarios', { data: { usuario: 'nadie', rol: 'admin' } })).status()).toBe(401);
  // DEMO=1: la cabecera X-Rol sigue sirviendo para la demo
  expect((await request.get('/api/inmuebles', { headers: H('funcionario') })).status()).toBe(200);
});

test('login: validación, credenciales malas y redirección de /login', async ({ request }) => {
  expect((await request.post('/api/auth/login', { data: { usuario: '', clave: '' } })).status()).toBe(400);
  const mal = await request.post('/api/auth/login', { data: { usuario: ADMIN.usuario, clave: 'no-es-la-clave-123' } });
  expect(mal.status()).toBe(401);
  expect((await mal.json()).error).toMatch(/incorrectos/);
  expect((await request.post('/api/auth/login', { data: { usuario: 'no-existe-qa', clave: 'cualquiera-123' } })).status(), 'mismo mensaje si no existe').toBe(401);
  const r = await request.get('/login', { maxRedirects: 0 });
  expect(r.status()).toBe(302);
  expect(r.headers()['location']).toBe('/app/login');
});

test('clave temporal: solo ve lo público hasta cambiarla; el cambio exige X-CSRF', async () => {
  const u = await crearUsuario(admin, 'prevencion');
  const s = (await entrar(base, u.usuario, u.temporal))!;
  try {
    expect(s.yo).toEqual(expect.objectContaining({ autenticado: true, rol: 'publico', debe_cambiar: true, admin: false, csrf: expect.any(String) }));
    expect(JSON.stringify(s.yo), 'la respuesta no trae hash ni clave').not.toMatch(/hash|clave_|scrypt/i);
    expect((await s.ctx.get('/api/inmuebles')).status(), 'debe_cambiar → público').toBe(403);
    expect((await s.ctx.get('/api/inmuebles', { headers: H('funcionario') })).status(), 'con sesión, X-Rol no cuenta').toBe(403);

    expect((await s.ctx.post('/api/auth/clave', { data: { actual: u.temporal, nueva: NUEVA } })).status(), 'sin X-CSRF').toBe(403);
    expect((await s.ctx.post('/api/auth/clave', { headers: { 'X-CSRF': 'otro' }, data: { actual: u.temporal, nueva: NUEVA } })).status(), 'CSRF distinto').toBe(403);
    expect((await cambiarClave(s, 'mala-actual-000', NUEVA)).status()).toBe(400);
    expect((await cambiarClave(s, u.temporal, 'corta')).status()).toBe(400);
    const ok = await cambiarClave(s, u.temporal, NUEVA);
    expect(ok.status()).toBe(200);
    expect(await ok.json()).toEqual(expect.objectContaining({ rol: 'funcionario', debe_cambiar: false }));
    expect((await s.ctx.get('/api/inmuebles')).status(), 'Prevención ya ve inmuebles').toBe(200);
    expect((await s.ctx.get('/api/usuarios')).status(), 'Prevención no administra').toBe(403);
    expect((await s.ctx.get('/api/auditoria')).status()).toBe(403);
  } finally { await s.ctx.dispose(); }
  expect(await entrar(base, u.usuario, u.temporal), 'la temporal ya no sirve').toBeNull();
});

test('mutaciones con sesión: X-CSRF obligatorio y origen ajeno rechazado', async () => {
  const sin = await admin.ctx.post('/api/usuarios', { data: { usuario: 'qa-sin-csrf', rol: 'campo' } });
  expect(sin.status()).toBe(403);
  expect((await sin.json()).error).toMatch(/CSRF/);
  const ajeno = await admin.ctx.post('/api/usuarios', { headers: { 'X-CSRF': admin.csrf, Origin: 'https://evil.example' }, data: { usuario: 'qa-ajeno', rol: 'campo' } });
  expect(ajeno.status()).toBe(403);
  const kb = await admin.ctx.post('/api/kb/reindexar');
  expect(kb.status(), 'también en rutas de datos').toBe(403);
  const lista = await (await admin.ctx.get('/api/usuarios')).json();
  expect(lista.map((x: any) => x.usuario)).not.toContain('qa-sin-csrf');
  expect(lista.map((x: any) => x.usuario)).not.toContain('qa-ajeno');
});

test('admin: crear (validación y duplicado), listar sin claves', async () => {
  const h = { 'X-CSRF': admin.csrf };
  expect((await admin.ctx.post('/api/usuarios', { headers: h, data: { usuario: 'X', rol: 'campo' } })).status()).toBe(400);
  expect((await admin.ctx.post('/api/usuarios', { headers: h, data: { usuario: 'qa-rol-malo', rol: 'jefe' } })).status()).toBe(400);
  const u = await crearUsuario(admin, 'campo');
  expect(u.temporal.length).toBeGreaterThanOrEqual(10);
  expect((await admin.ctx.post('/api/usuarios', { headers: h, data: { usuario: u.usuario, rol: 'campo' } })).status()).toBe(409);
  const txt = await (await admin.ctx.get('/api/usuarios')).text();
  expect(txt).toContain(u.usuario);
  expect(txt, 'listado sin hash ni clave temporal').not.toMatch(/"hash"|clave_temporal|scrypt/i);
  expect(txt).not.toContain(u.temporal);
});

test('campo: ve lo de campo, no Configuración ni usuarios', async () => {
  const u = await crearUsuario(admin, 'campo');
  const t = (await entrar(base, u.usuario, u.temporal))!;
  await cambiarClave(t, u.temporal, NUEVA); await t.ctx.dispose();
  const s = (await entrar(base, u.usuario, NUEVA))!;
  try {
    expect(s.yo).toEqual(expect.objectContaining({ rol: 'campo', admin: false }));
    expect((await s.ctx.get('/api/servicios')).status()).toBe(403);
    expect((await s.ctx.get('/api/kb')).status()).toBe(403);
    expect((await s.ctx.get('/api/usuarios')).status()).toBe(403);
    expect((await s.ctx.get('/api/visitas')).status()).toBe(200);
  } finally { await s.ctx.dispose(); }
});

test('desactivar y cambiar rol cortan la sesión de inmediato; reset vuelve a clave temporal', async () => {
  const h = { 'X-CSRF': admin.csrf };
  const u = await crearUsuario(admin, 'prevencion');
  const t = (await entrar(base, u.usuario, u.temporal))!;
  await cambiarClave(t, u.temporal, NUEVA); await t.ctx.dispose();

  let s = (await entrar(base, u.usuario, NUEVA))!;
  expect((await s.ctx.get('/api/inmuebles')).status()).toBe(200);
  expect((await admin.ctx.patch(`/api/usuarios/${u.id}`, { headers: h, data: { rol: 'campo' } })).status()).toBe(200);
  const v = await s.ctx.get('/api/inmuebles');
  expect(v.status(), 'cambio de rol → sesión vencida').toBe(401);
  expect((await v.json()).sesion_vencida).toBe(true);
  await s.ctx.dispose();

  s = (await entrar(base, u.usuario, NUEVA))!;
  expect(s.yo.rol).toBe('campo');
  expect((await admin.ctx.patch(`/api/usuarios/${u.id}`, { headers: h, data: { activo: false } })).status()).toBe(200);
  expect((await s.ctx.get('/api/auth/yo')).status(), 'desactivado → 401').toBe(401);
  await s.ctx.dispose();
  expect(await entrar(base, u.usuario, NUEVA), 'desactivado no entra').toBeNull();

  expect((await admin.ctx.patch(`/api/usuarios/${u.id}`, { headers: h, data: { activo: true } })).status()).toBe(200);
  const reset = await (await admin.ctx.post(`/api/usuarios/${u.id}/reset`, { headers: h })).json();
  expect(reset.usuario.debe_cambiar).toBeTruthy();
  expect(await entrar(base, u.usuario, NUEVA), 'tras reset la clave anterior no sirve').toBeNull();
  const r = (await entrar(base, u.usuario, reset.clave_temporal))!;
  expect(r.yo.debe_cambiar).toBe(true);
  await r.ctx.dispose();
});

test('el admin no puede quitarse el rol ni desactivarse', async () => {
  const h = { 'X-CSRF': admin.csrf };
  const id = admin.yo.usuario.id;
  expect((await admin.ctx.patch(`/api/usuarios/${id}`, { headers: h, data: { rol: 'campo' } })).status()).toBe(400);
  expect((await admin.ctx.patch(`/api/usuarios/${id}`, { headers: h, data: { activo: false } })).status()).toBe(400);
  expect((await admin.ctx.patch('/api/usuarios/999999', { headers: h, data: { nombre: 'x' } })).status()).toBe(404);
});

test('auditoría registra ingresos, fallos y cambios; logout cierra la sesión', async () => {
  const aud = await (await admin.ctx.get('/api/auditoria?n=500')).json();
  const filas = Array.isArray(aud) ? aud : aud.eventos ?? aud.filas ?? [];
  const acciones = new Set(filas.map((e: any) => e.accion));
  for (const a of ['admin_inicial', 'login', 'login_fallido', 'usuario_creado', 'clave_cambiada', 'usuario_editado', 'usuario_desactivado', 'clave_reseteada']) {
    expect(acciones.has(a), `auditoría: ${a}`).toBe(true);
  }
  expect(JSON.stringify(filas), 'la auditoría no guarda claves').not.toMatch(/clave-propia|clave-temporal|clave-admin/);

  const s = await sesionAdmin(base);
  expect((await s.ctx.post('/api/auth/logout', { headers: { 'X-CSRF': s.csrf } })).status()).toBe(200);
  const yo = await (await s.ctx.get('/api/auth/yo')).json();
  expect(yo.autenticado).toBe(false);
  await s.ctx.dispose();
});
