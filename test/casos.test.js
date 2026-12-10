// Casos por muestra: subir una muestra (zip o CSV sueltos), modelarla con su propio plan, proponer zonas cuando no
// trae mapa de amenazas, compararla con la muestra base y el endpoint del panel Escenarios. Sin red (IA=off).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';

process.env.IA = 'off';
const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'casos-'));
process.env.DIR_CASOS = tmp;
const { cargarTodo } = await import('../server/datos/index.js');
const { proponerZonas, clasificarArchivos } = await import('../server/datos/casos.js');

const leer = (f) => fs.readFile(path.join('data/sample', f), 'utf8');
const b64 = (t) => Buffer.from(t).toString('base64');
let server, url;
before(async () => {
  const datos = await cargarTodo();
  const { crearRutas } = await import('../server/api/rutas.js');
  const { rolDe } = await import('../server/api/privacidad.js');
  const manejar = crearRutas(datos);
  server = http.createServer(async (req, res) => {
    try { await manejar(req, res, new URL(req.url, 'http://x'), rolDe(req)); }
    catch (e) { if (!res.headersSent) { res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); } else res.end(); }
  });
  await new Promise((ok) => server.listen(0, ok));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server?.close(); await fs.rm(tmp, { recursive: true, force: true }); });

const api = async (ruta, rol = 'funcionario', init = {}) => {
  const r = await fetch(url + ruta, { ...init, headers: { 'Content-Type': 'application/json', 'X-Rol': rol, ...(init.headers ?? {}) } });
  return { status: r.status, body: await r.json() };
};

test('reconoce los archivos de la muestra por su nombre', () => {
  const c = clasificarArchivos({ 'sample/inmuebles.csv': 'a', 'sample/hogares.csv': 'b', 'sample/zonas_amenaza.geojson': 'c', 'sample/diccionario_de_datos.csv': 'x', 'README.md': 'y' });
  assert.deepEqual(Object.keys(c).sort(), ['hogares', 'inmuebles', 'zonas']);
});

test('zonas propuestas: agrupa por amenaza a ≤ 400 m y continúa la numeración', () => {
  const f = (id, tipo, lat, lon) => ({ id_inmueble: id, tipo_amenaza: tipo, latitud: String(lat), longitud: String(lon), barrio: 'B', localidad: 'L', id_zona: '' });
  const filas = [
    f('A', 'inundacion', 10.9600, -74.8000), f('B', 'inundacion', 10.9620, -74.8000), // 222 m: mismo grupo
    f('A2', 'inundacion', 10.9610, -74.8010),
    f('C', 'inundacion', 10.9900, -74.8000), f('C2', 'inundacion', 10.9910, -74.8000), f('C3', 'inundacion', 10.9905, -74.8010), // lejos: otro grupo
    f('E', 'inundacion', 10.9750, -74.8300),                                         // sola: se suma al grupo más cercano
    f('D', 'deslizamiento', 10.9601, -74.8001),                                      // otra amenaza: otro grupo (sin vecinos, se queda sola)
  ];
  const p = proponerZonas(filas, new Set(['ZI-01']), { inundacion: 25 });
  assert.equal(p.features.length, 3);
  assert.equal(p.asignacion.get('A'), p.asignacion.get('B'));
  assert.notEqual(p.asignacion.get('A'), p.asignacion.get('C'));
  assert.ok(['ZI-02', 'ZI-03'].includes(p.asignacion.get('E')), 'la vivienda sola no crea su propia zona');
  assert.equal(p.asignacion.get('A'), 'ZI-02', 'sigue después de ZI-01');
  assert.equal(p.asignacion.get('D'), 'ZD-01');
  for (const z of p.features) { assert.equal(z.properties.propuesta, true); assert.equal(z.geometry.type, 'Polygon'); }
  assert.equal(p.features.find((z) => z.properties.id_zona === 'ZI-02').properties.umbral_lluvia_mm_h, 25);
});

test('un .zip con la muestra completa crea un caso con el mismo plan que la base', async () => {
  const zip = new JSZip();
  for (const f of ['inmuebles.csv', 'hogares.csv', 'zonas_amenaza.geojson', 'costos_referencia.csv']) zip.file(`sample/${f}`, await leer(f));
  const base64 = (await zip.generateAsync({ type: 'nodebuffer' })).toString('base64');
  const r = await api('/api/casos', 'funcionario', { method: 'POST', body: JSON.stringify({ nombre: 'Copia', archivos: [{ nombre: 'muestra.zip', base64 }] }) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const base = await cargarTodo();
  assert.equal(r.body.caso.resumen.criticos_antes, base.indicadores.meta.criticos_antes);
  assert.equal(r.body.caso.resumen.costo_total_cop, base.indicadores.meta.costo_total_cop);
  assert.equal(r.body.caso.resumen.zonas_propuestas, 0);
});

test('sin mapa de amenazas: zonas propuestas y un plan propio; se compara y se borra', async () => {
  const lineas = (await leer('inmuebles.csv')).split(/\r?\n/);
  const iz = lineas[0].split(',').indexOf('id_zona');
  const sinZona = lineas.map((l, i) => (i === 0 || !l ? l : l.split(',').map((v, j) => (j === iz ? '' : v)).join(','))).join('\n');
  const r = await api('/api/casos', 'funcionario', { method: 'POST', body: JSON.stringify({ nombre: 'Sin mapa', archivos: [{ nombre: 'inmuebles.csv', base64: b64(sinZona) }] }) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const c = r.body.caso;
  assert.ok(c.resumen.zonas_propuestas > 0 && c.resumen.zonas === c.resumen.zonas_propuestas);
  assert.ok(c.advertencias.some((a) => /no trae mapa de amenazas/.test(a)));
  // Sin hogares el puntaje pierde la vulnerabilidad social; aun así el plan sale con zonas propias y críticos que bajan.
  assert.ok(c.resumen.criticos_antes > c.resumen.criticos_despues, `críticos: ${c.resumen.criticos_antes} → ${c.resumen.criticos_despues}`);
  assert.ok(c.advertencias.some((a) => /no trae hogares/.test(a)));

  const d = await api(`/api/casos/${c.id}`);
  assert.equal(d.status, 200);
  assert.ok(d.body.plan.every((z) => z.propuesta));
  assert.ok(d.body.zonas.features.length >= d.body.plan.length);

  const lista = await api('/api/casos');
  assert.equal(lista.body.casos[0].id, 'muestra');
  const cmp = await api(`/api/casos/comparar?ids=muestra,${c.id}`);
  assert.equal(cmp.body.casos.length, 2);

  const esc = await api(`/api/escenarios?caso=${c.id}&monto=5000%20millones`);
  assert.equal(esc.status, 200);
  assert.equal(esc.body.presupuesto.monto_cop, 5e9);

  assert.equal((await api(`/api/casos/${c.id}`, 'funcionario', { method: 'DELETE' })).status, 200);
  assert.equal((await api(`/api/casos/${c.id}`)).status, 404);
});

test('permisos: Campo no sube casos; los escenarios de Campo no traen presupuesto', async () => {
  assert.equal((await api('/api/casos', 'campo')).status, 403);
  assert.equal((await api('/api/escenarios', 'publico')).status, 403);
  const e = await api('/api/escenarios?monto=5000%20millones&zona=ZI-01', 'campo');
  assert.equal(e.status, 200);
  assert.equal(e.body.presupuesto, undefined);
  assert.equal(e.body.proyeccion.alcance.id_zona ?? 'ZI-01', 'ZI-01');
  const f = await api('/api/escenarios?monto=10000%20millones&criterio=vulnerables');
  assert.equal(f.body.curva.length, 21);
  assert.equal(f.body.curva.at(-1).criticos, 5);
  assert.equal(f.body.presupuesto.criterio, 'vulnerables');
});

test('un archivo sin inmuebles se rechaza con un mensaje claro', async () => {
  const r = await api('/api/casos', 'funcionario', { method: 'POST', body: JSON.stringify({ nombre: 'Mal', archivos: [{ nombre: 'hogares.csv', base64: b64('id_hogar\n1\n') }] }) });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /inmuebles/);
});
