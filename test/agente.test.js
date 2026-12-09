// Flujos de análisis del agente (server/agente): validación estricta, permisos (solo Prevención),
// aprobación humana obligatoria en el aviso a hogares, corrida en seco que no envía nada, versiones,
// ajustes que lee el chat y CSRF con una sesión real.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-agente-'));
const ARCHIVO = path.join(DIR, 'flujos.json');
process.env.AGENTE_ARCHIVO = ARCHIVO;
process.env.IA = 'off';

const ag = await import('../server/agente/flujos.js');
let datos, server, url;
const servidores = [];

before(async () => {
  const { cargarTodo } = await import('../server/datos/index.js');
  const { crearRutas } = await import('../server/api/rutas.js');
  const { rolDe } = await import('../server/api/privacidad.js');
  datos = await cargarTodo();
  const manejar = crearRutas(datos);
  server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try { await manejar(req, res, u, rolDe(req)); } catch (e) { if (!res.headersSent) { res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); } else res.end(); }
  });
  await new Promise((ok) => server.listen(0, ok));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server?.close();
  await Promise.all(servidores.map((p) => new Promise((ok) => { p.once('exit', ok); p.kill(); })));
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch {}
});

const pedir = async (ruta, { rol = 'funcionario', method = 'GET', body } = {}) => {
  const r = await fetch(url + ruta, { method, headers: { 'X-Rol': rol, 'X-Usuario': 'prueba', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const flujo = async (id) => (await pedir(`/api/agente/flujos/${id}`)).json;

// ------------------------------------------------------------------ semillas y validación
test('agente: las 4 semillas existen y pasan su propia validación', async () => {
  const { json } = await pedir('/api/agente/flujos');
  assert.deepEqual(json.flujos.map((f) => f.id).sort(), ['alerta-lluvia', 'aviso-hogares', 'explicacion-vivienda', 'priorizacion-visitas']);
  for (const f of json.flujos) {
    const completo = await flujo(f.id);
    assert.doesNotThrow(() => ag.validarFlujo(completo, completo, datos), f.id);
  }
  assert.equal(json.flujos.find((f) => f.id === 'aviso-hogares').aprobacion_humana, true);
  assert.equal(json.catalogo.canales.sms.max, 306, 'el límite del SMS sale de notificaciones/canales.js');
});

test('agente: validación estricta con errores claros', async () => {
  const f = await flujo('alerta-lluvia');
  const mal = (cambio, re) => assert.throws(() => ag.validarFlujo({ ...f, ...cambio }, f, datos), (e) => re.test(e.message), JSON.stringify(cambio));
  mal({ disparador: { tipo: 'rayo' } }, /disparador/);
  mal({ disparador: { tipo: 'horario', hora: '25:00' } }, /HH:MM/);
  mal({ condiciones: { ...f.condiciones, umbral: { modo: 'global', global_mm_h: -3 } } }, /umbral global/);
  mal({ condiciones: { ...f.condiciones, umbral: { modo: 'por_zona', por_zona: { 'ZX-99': 20 } } } }, /ZX-99 no existe/);
  mal({ condiciones: { ...f.condiciones, umbral: { modo: 'ninguno' } } }, /necesita un umbral/);
  mal({ condiciones: { ...f.condiciones, probabilidad_min_pct: 140 } }, /probabilidad/);
  mal({ condiciones: { ...f.condiciones, niveles: [] } }, /niveles de riesgo/);
  mal({ condiciones: { ...f.condiciones, amenazas: ['volcan'] } }, /volcan/);
  mal({ pasos: [...f.pasos].reverse() }, /fuera de orden/);
  mal({ plantillas: { app_interna: 'Hola {nombre_familia}' } }, /\{nombre_familia\}/);
  mal({ canales: ['fax'] }, /fax/);
  mal({ destinatarios: { internos: [], hogares: { solo_con_consentimiento: true } } }, /interno/);
  mal({ id: 'otro' }, /identificador/);
  mal({ clave_rara: 1 }, /no reconocidos/);
  // La API responde 400 con la lista de errores.
  const r = await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { condiciones: { ...f.condiciones, niveles: [] }, disparador: { tipo: 'rayo' } } });
  assert.equal(r.status, 400);
  assert.ok(r.json.errores.length >= 2, 'devuelve todos los errores, no solo el primero');
});

test('agente: un SMS que pasaría del límite con los datos de alguna zona no se guarda', async () => {
  const f = await flujo('aviso-hogares');
  const largo = `${f.plantillas.sms} ${'Atienda las indicaciones del comité barrial. '.repeat(3)}`;
  const r = await pedir('/api/agente/flujos/aviso-hogares', { method: 'PUT', body: { plantillas: { ...f.plantillas, sms: largo } } });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /SMS pasa del límite de 306 caracteres/);
});

// ------------------------------------------------------------------ permisos
test('agente: Campo y Ciudadanía reciben 403 en todo', async () => {
  const f = await flujo('alerta-lluvia');
  for (const rol of ['campo', 'publico']) {
    for (const [ruta, method, body] of [
      ['/api/agente/flujos', 'GET'], ['/api/agente/flujos/alerta-lluvia', 'GET'], ['/api/agente/flujos/alerta-lluvia/historial', 'GET'],
      ['/api/agente/flujos/alerta-lluvia', 'PUT', { ...f, activo: false }], ['/api/agente/flujos/alerta-lluvia/probar', 'POST', {}],
      ['/api/agente/flujos/alerta-lluvia/restaurar', 'POST', { version: 1 }], ['/api/agente/ajustes', 'GET'], ['/api/agente/ajustes', 'PUT', { tono: 'cercano' }],
      ['/api/agente/bitacora', 'GET'],
    ]) {
      const r = await pedir(ruta, { rol, method, body });
      assert.equal(r.status, 403, `${rol} ${method} ${ruta}`);
      assert.match(r.json.error, /equipo de Prevención/);
    }
  }
  assert.equal((await flujo('alerta-lluvia')).activo, true, 'nada cambió');
});

// ------------------------------------------------------------------ aprobación humana
test('agente: no se puede quitar ni apagar la aprobación humana del aviso a hogares', async () => {
  const f = await flujo('aviso-hogares');
  const sin = await pedir('/api/agente/flujos/aviso-hogares', { method: 'PUT', body: { pasos: f.pasos.filter((p) => p.tipo !== 'aprobacion') } });
  assert.equal(sin.status, 400);
  assert.match(sin.json.error, /aprobación humana es obligatoria/);
  const apagada = await pedir('/api/agente/flujos/aviso-hogares', { method: 'PUT', body: { pasos: f.pasos.map((p) => (p.tipo === 'aprobacion' ? { ...p, activo: false } : p)) } });
  assert.equal(apagada.status, 400);
  // Ni probando un borrador ni restaurando una versión se salta la regla.
  const probar = await pedir('/api/agente/flujos/aviso-hogares/probar', { method: 'POST', body: { flujo: { ...f, pasos: f.pasos.filter((p) => p.tipo !== 'aprobacion') } } });
  assert.equal(probar.status, 400);
  // Tampoco a hogares sin consentimiento ni por el canal interno.
  const sinConsent = await pedir('/api/agente/flujos/aviso-hogares', { method: 'PUT', body: { destinatarios: { internos: [], hogares: { solo_con_consentimiento: false } } } });
  assert.match(sinConsent.json.error, /Ley 1581/);
  const enApp = await pedir('/api/agente/flujos/aviso-hogares', { method: 'PUT', body: { canales: ['app_interna'], plantillas: { app_interna: 'x' } } });
  assert.match(enApp.json.error, /solo para el equipo/);
  assert.equal((await flujo('aviso-hogares')).version, f.version, 'no se guardó ninguna versión');
});

// ------------------------------------------------------------------ corrida en seco
test('agente: la corrida en seco no envía nada ni guarda nada', async () => {
  // Aun con un proveedor «real» configurado, la prueba no lo toca (si lo hiciera, ZommIA lanzaría «integración pendiente»).
  const antes = { NOTIF_PROVEEDOR: process.env.NOTIF_PROVEEDOR, NOTIF_MODO: process.env.NOTIF_MODO };
  process.env.NOTIF_PROVEEDOR = 'zommia'; process.env.NOTIF_MODO = 'real';
  try {
    const existia = fs.existsSync(ARCHIVO);
    const mtime = existia ? fs.statSync(ARCHIVO).mtimeMs : null;
    const v = (await flujo('aviso-hogares')).version;
    const r = await pedir('/api/agente/flujos/aviso-hogares/probar', { method: 'POST', body: {} });
    assert.equal(r.status, 200);
    const p = r.json;
    assert.equal(p.simulacion, true);
    assert.equal(p.enviado, false);
    assert.equal(p.requiere_aprobacion, true);
    assert.ok(p.zonas_disparadas > 0, 'con la hora pico de la demo alguna zona llega al umbral');
    assert.ok(p.hogares.reciben > 0 && p.hogares.reciben <= p.hogares.con_consentimiento, 'solo hogares con consentimiento');
    assert.equal(p.hogares.en_zonas, p.hogares.con_consentimiento + p.hogares.sin_consentimiento);
    assert.deepEqual(p.mensajes.map((m) => m.canal), ['whatsapp', 'sms', 'llamada']);
    const sms = p.mensajes.find((m) => m.canal === 'sms');
    assert.doesNotMatch(sms.texto, /[áéíóú]/, 'el SMS va sin tildes');
    assert.ok(sms.caracteres <= 306 && sms.segmentos >= 1);
    assert.match(p.mensajes.find((m) => m.canal === 'llamada').texto, /^Mensaje de la Alcaldía\..*uno, dos, tres/);
    assert.match(p.pasos.at(-1).resultado, /no se envió nada/);
    assert.equal((await flujo('aviso-hogares')).version, v, 'la prueba no crea versiones');
    assert.equal(fs.existsSync(ARCHIVO), existia);
    if (existia) assert.equal(fs.statSync(ARCHIVO).mtimeMs, mtime, 'la prueba no escribe en disco');
  } finally {
    for (const [k, val] of Object.entries(antes)) if (val === undefined) delete process.env[k]; else process.env[k] = val;
  }
});

test('agente: probar un borrador con umbral global alto no dispara ninguna zona', async () => {
  const f = await flujo('alerta-lluvia');
  const r = await pedir('/api/agente/flujos/alerta-lluvia/probar', { method: 'POST', body: { flujo: { ...f, condiciones: { ...f.condiciones, umbral: { modo: 'global', global_mm_h: 290 } } } } });
  assert.equal(r.status, 200);
  assert.equal(r.json.zonas_disparadas, 0);
  assert.equal(r.json.mensajes.length, 0);
});

// ------------------------------------------------------------------ versiones, restaurar, bitácora
test('agente: guardar crea versión con bitácora; restaurar vuelve atrás; 409 si la versión es vieja', async () => {
  const f = await flujo('alerta-lluvia');
  const r = await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { version: f.version, condiciones: { ...f.condiciones, umbral: { modo: 'por_zona', por_zona: { 'ZI-01': 18 } } } } });
  assert.equal(r.status, 200);
  assert.equal(r.json.flujo.version, f.version + 1);
  assert.match(r.json.cambios[0], /Umbral de lluvia: por zona \(los del plan\) → por zona \(ZI-01: 18\)/);
  assert.equal((await ag.umbralesVigentes()).por_zona['ZI-01'], 18, 'el clima leería el umbral nuevo');
  assert.equal((await ag.umbralesVigentes()).por_zona['ZI-07'], 40, 'las demás zonas siguen con el del plan');

  const vieja = await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { version: f.version, activo: false } });
  assert.equal(vieja.status, 409);

  const h = (await pedir('/api/agente/flujos/alerta-lluvia/historial')).json.versiones;
  assert.deepEqual(h.map((x) => x.version), [f.version + 1, f.version]);
  assert.equal(h[0].usuario, 'prueba');

  const rest = await pedir('/api/agente/flujos/alerta-lluvia/restaurar', { method: 'POST', body: { version: f.version } });
  assert.equal(rest.status, 200);
  assert.equal(rest.json.flujo.version, f.version + 2);
  assert.match(rest.json.cambios[0], /Restauró la versión/);
  assert.equal((await ag.umbralesVigentes()).por_zona['ZI-01'], 25);

  const b = (await pedir('/api/agente/bitacora?id=alerta-lluvia')).json.bitacora;
  assert.deepEqual(b.slice(0, 2).map((x) => x.accion), ['restaurar', 'editar']);
  assert.ok(fs.existsSync(ARCHIVO), 'se guarda en el archivo del agente');

  const off = await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { activo: false } });
  assert.deepEqual(off.json.cambios, ['Desactivó el flujo']);
  await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { activo: true } });
  assert.equal((await pedir('/api/agente/flujos/no-existe')).status, 404);
});

// ------------------------------------------------------------------ ajustes
test('agente: ajustes del chat con validación y efecto en el prompt', async () => {
  const mal = await pedir('/api/agente/ajustes', { method: 'PUT', body: { tono: 'gracioso', max_viviendas: 0 } });
  assert.equal(mal.status, 400);
  assert.equal(mal.json.errores.length, 2);
  const ok = await pedir('/api/agente/ajustes', { method: 'PUT', body: { tono: 'cercano', citar_fuentes: false, max_viviendas: 5 } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.max_viviendas, 5);
  const a = await ag.ajustesAgente();
  assert.match(ag.instruccionesAjustes(a), /cercano/);
  assert.doesNotMatch(ag.instruccionesAjustes(a), /corchetes/);
  assert.match(ag.instruccionesAjustes({ tono: 'formal', citar_fuentes: true }), /formal.*\[1\]/s);
  await pedir('/api/agente/ajustes', { method: 'PUT', body: { tono: 'formal', citar_fuentes: true, max_viviendas: 10 } });
});

// ------------------------------------------------------------------ CSRF y sesión real
async function puertoLibre() {
  const s = net.createServer();
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address();
  await new Promise((ok) => s.close(ok));
  return port;
}

test('agente: con sesión, guardar exige el token CSRF; Campo con sesión recibe 403', async () => {
  const { abrirAlmacen } = await import('../server/auth/almacen.js');
  const F = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/auth-prueba.json'), 'utf8'));
  const DB = path.join(DIR, 'auth.db');
  const a = abrirAlmacen(DB);
  for (const u of [F.prevencion, F.campo]) await a.crear(u);
  a.cerrar();
  const port = await puertoLibre();
  const p = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), IA: 'off', AUTH_DB: DB, DEMO: '', AUTH_DEMO: '', ADMIN_USUARIO: '', ADMIN_CLAVE: '', AGENTE_ARCHIVO: path.join(DIR, 'csrf.json') },
  });
  servidores.push(p);
  let log = '';
  p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  const base = `http://localhost:${port}`;
  let listo = false;
  for (let i = 0; i < 100 && !listo; i++) { try { listo = (await fetch(`${base}/api/estado`)).ok; } catch {} if (!listo) await new Promise((r) => setTimeout(r, 150)); }
  assert.ok(listo, log);

  const entrar = async (u) => {
    const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: u.usuario, clave: u.clave }) });
    const cookies = r.headers.getSetCookie().map((c) => c.split(';')[0]);
    return { cookie: cookies.join('; '), csrf: decodeURIComponent(cookies.find((c) => c.startsWith('tp_csrf=')).split('=')[1]) };
  };
  const prev = await entrar(F.prevencion);
  const cuerpo = JSON.stringify({ activo: false });
  const sinToken = await fetch(`${base}/api/agente/flujos/alerta-lluvia`, { method: 'PUT', headers: { Cookie: prev.cookie, 'Content-Type': 'application/json' }, body: cuerpo });
  assert.equal(sinToken.status, 403);
  assert.match((await sinToken.json()).error, /CSRF/);
  const conToken = await fetch(`${base}/api/agente/flujos/alerta-lluvia`, { method: 'PUT', headers: { Cookie: prev.cookie, 'Content-Type': 'application/json', 'X-CSRF': prev.csrf }, body: cuerpo });
  assert.equal(conToken.status, 200);
  const j = await conToken.json();
  assert.equal(j.flujo.actualizado_por, F.prevencion.usuario, 'la bitácora toma el usuario de la sesión');

  const campo = await entrar(F.campo);
  const c = await fetch(`${base}/api/agente/flujos`, { headers: { Cookie: campo.cookie } });
  assert.equal(c.status, 403);
});
