// Reportes ciudadanos (landing): anónimos, con datos sensibles ocultos y lista completa solo para el equipo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-reportes-'));
process.env.REPORTES_ARCHIVO = path.join(dir, 'reportes.json');
const { cargarTodo } = await import('../server/datos/index.js');
const { crearRutas } = await import('../server/api/rutas.js');
const { limpiarDescripcion } = await import('../server/api/reportes.js');
const datos = await cargarTodo();
const manejar = crearRutas(datos);

async function pedir(metodo, ruta, { body, rol = 'publico' } = {}) {
  const req = { method: metodo, headers: {}, on(ev, fn) { if (ev === 'data' && body) fn(JSON.stringify(body)); if (ev === 'end') fn(); return this; } };
  let status = 200, cuerpo = '';
  const res = { statusCode: 200, headersSent: false, setHeader() {}, writeHead(s) { status = s; this.headersSent = true; }, end(b) { cuerpo = b ?? ''; } };
  try { await manejar(req, res, new URL(`http://x${ruta}`), rol); } catch (e) { return { status: e.status || 500, json: { error: e.message } }; }
  return { status, json: cuerpo ? JSON.parse(cuerpo) : null };
}

test('oculta teléfonos, cédulas y correos de la descripción', () => {
  const t = limpiarDescripcion('Llamar a 300 123 4567 o pepe@correo.com, cédula 1.045.678.901. El arroyo está tapado');
  assert.doesNotMatch(t, /300|4567|pepe@|1\.045/);
  assert.match(t, /\[número omitido\].*\[correo omitido\]/);
  assert.match(t, /arroyo está tapado/);
});

test('reporte: valida, guarda con radicado y se consulta sin texto libre', async () => {
  assert.equal((await pedir('POST', '/api/publico/reportes', { body: { barrio: 'Narnia', tipo: 'grieta' } })).status, 400);
  assert.equal((await pedir('POST', '/api/publico/reportes', { body: { barrio: 'Loma Verde', tipo: 'meteorito' } })).status, 400);
  const r = await pedir('POST', '/api/publico/reportes', { body: { barrio: 'loma verde', tipo: 'grieta', descripcion: 'Grieta nueva en la calle. Mi cel 3011234567' } });
  assert.equal(r.status, 201);
  assert.match(r.json.radicado, /^TP-\d{4}-\d{5}$/);
  assert.equal(r.json.barrio, 'Loma Verde');
  assert.ok(!('descripcion' in r.json));
  const c = await pedir('GET', `/api/publico/reportes/${r.json.radicado}`);
  assert.equal(c.status, 200);
  assert.equal(c.json.estado, 'recibido');
  assert.ok(!('descripcion' in c.json));
  const guardado = JSON.parse(fs.readFileSync(process.env.REPORTES_ARCHIVO, 'utf8'));
  assert.doesNotMatch(JSON.stringify(guardado), /3011234567/);
  assert.equal((await pedir('GET', '/api/publico/reportes/TP-0000-99999')).status, 404);
});

test('la lista completa de reportes es solo para funcionario y campo', async () => {
  assert.equal((await pedir('GET', '/api/reportes')).status, 403);
  const f = await pedir('GET', '/api/reportes', { rol: 'funcionario' });
  assert.equal(f.status, 200);
  assert.ok(f.json.length >= 1);
  assert.equal((await pedir('GET', '/api/reportes', { rol: 'campo' })).status, 200);
});
