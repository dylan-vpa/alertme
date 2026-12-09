// Base de conocimiento del chat: formato, almacén con registro y papelera, permisos de la API
// y que un documento interno nunca llegue a una respuesta para Ciudadanía.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Copia de las semillas en una carpeta temporal: las pruebas nunca tocan data/kb.
const KB = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-'));
for (const f of fs.readdirSync(path.join(ROOT, 'data/kb'))) if (f.endsWith('.md')) fs.copyFileSync(path.join(ROOT, 'data/kb', f), path.join(KB, f));
process.env.KB_DIR = KB;
process.env.IA = 'off';

const SECRETO = 'ZAFIRO-INTERNO-7731';
const { parsearDocumento, serializarDocumento, validarMeta, trocear, crearBase, fragmentosDe } = await import('../server/kb/base.js');
const { htmlAMarkdown, aMarkdown } = await import('../server/kb/convertir.js');
const { puedeVerDoc, puede } = await import('../server/api/permisos.js');

// ------------------------------------------------------------------ formato
test('kb: cabecera de metadatos ida y vuelta', () => {
  const meta = { id: 'x', titulo: 'Guía: "lluvias"', tipo: 'guia', visibilidad: 'publica', activo: false, url: 'https://a.b/c' };
  const { meta: m, cuerpo } = parsearDocumento(serializarDocumento(meta, '## Uno\n\nTexto'));
  assert.equal(m.titulo, 'Guía: "lluvias"');
  assert.equal(m.activo, false);
  assert.equal(m.url, 'https://a.b/c');
  assert.equal(cuerpo, '## Uno\n\nTexto');
});

test('kb: validarMeta pone interna por defecto y rechaza lo inválido', () => {
  const v = validarMeta({ titulo: 'P', tipo: 'Guía' });
  assert.equal(v.visibilidad, 'interna');
  assert.equal(v.tipo, 'guia');
  assert.equal(v.vigencia, 'vigente');
  assert.equal(validarMeta({ titulo: 'P', visibilidad: 'Pública' }).visibilidad, 'publica');
  assert.throws(() => validarMeta({}), /título/);
  assert.throws(() => validarMeta({ titulo: 'P', tipo: 'poema' }), /tipo/);
  assert.throws(() => validarMeta({ titulo: 'P', url: 'ftp://x' }), /url/);
  assert.throws(() => validarMeta({ titulo: 'P', fecha: '12/2020' }), /fecha/);
});

test('kb: trocear respeta títulos y artículos, y no pasa del tamaño de GTE', () => {
  const f = trocear(`# Ley\nPreámbulo.\nARTÍCULO 1o. OBJETO. ${'a'.repeat(30)}\nARTÍCULO 2o. ALCANCE. ${'Frase larga. '.repeat(120)}\n## Anexo\nFin.`);
  assert.equal(f[0].seccion, 'Ley');
  assert.ok(f.some((x) => /^ARTÍCULO 1o/.test(x.seccion)));
  assert.ok(f.filter((x) => /^ARTÍCULO 2o/.test(x.seccion)).length > 1, 'el artículo largo se parte');
  assert.equal(f.at(-1).seccion, 'Anexo');
  assert.ok(f.every((x) => x.texto.length <= 560));
});

test('kb: conversión de DOCX (HTML de mammoth) y TXT a Markdown', async () => {
  assert.equal(htmlAMarkdown('<h1>Plan</h1><p>Uno &amp; dos</p><ul><li>a</li><li><strong>b</strong></li></ul>'), '# Plan\n\nUno & dos\n\n- a\n- **b**');
  const { markdown, titulo } = await aMarkdown('nota.txt', Buffer.from('﻿# Protocolo\r\nTexto'));
  assert.equal(markdown, '# Protocolo\nTexto');
  assert.equal(titulo, 'Protocolo');
  await assert.rejects(aMarkdown('virus.exe', Buffer.from('x')), /no admitido/);
});

// ------------------------------------------------------------------ almacén
test('kb: crear, editar, desactivar y eliminar dejan registro y papelera', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-alm-'));
  const b = crearBase(dir);
  const quien = { usuario: 'ana', rol: 'funcionario' };
  const d = await b.crear({ meta: { titulo: 'Protocolo de evacuación', tipo: 'protocolo' }, texto: '## Paso 1\nSalir.' }, quien);
  assert.equal(d.meta.id, 'protocolo-de-evacuacion');
  assert.equal(d.meta.visibilidad, 'interna');
  assert.equal((await b.crear({ meta: { titulo: 'Protocolo de evacuación' }, texto: 'otro' }, quien)).meta.id, 'protocolo-de-evacuacion-2');

  const e = await b.actualizar(d.meta.id, { texto: '## Paso 1\nSalir rápido.', visibilidad: 'publica' }, { usuario: 'luis', rol: 'funcionario' });
  assert.equal(e.meta.visibilidad, 'publica');
  assert.equal(e.meta.actualizado_por, 'luis');
  assert.notEqual(e.hash, d.hash);
  assert.equal((await b.actualizar(d.meta.id, { visibilidad: 'publica' }, quien)).hash, e.hash, 'sin cambios no escribe');
  await b.actualizar(d.meta.id, { activo: false }, quien);
  assert.equal(fragmentosDe(await b.listar()).filter((f) => f.kb_id === d.meta.id).length, 0, 'desactivado no entra al corpus');

  assert.equal(await b.eliminar(d.meta.id, quien), true);
  assert.equal(await b.obtener(d.meta.id), null);
  assert.equal(fs.readdirSync(path.join(dir, '_papelera')).length, 1, 'eliminar no borra: mueve a la papelera');

  const reg = await b.registro({ id: d.meta.id });
  assert.deepEqual(reg.map((r) => r.accion), ['eliminar', 'desactivar', 'editar', 'crear']);
  assert.deepEqual(reg[2].campos.sort(), ['texto', 'visibilidad']);
  assert.equal(reg[2].usuario, 'luis');
  assert.ok(reg.every((r) => r.fecha && r.rol === 'funcionario'));
});

test('kb: las semillas cargan, con la Ley 1523 por artículo y el modelo como interno', async () => {
  const docs = await crearBase(KB).listar();
  assert.ok(docs.length >= 9);
  const frags = fragmentosDe(docs);
  const ley = frags.filter((f) => f.kb_id === 'ley-1523-2012');
  assert.ok(ley.length > 40 && ley.every((f) => f.publico));
  assert.ok(ley.some((f) => /ARTÍCULO 4o/.test(f.fuente)));
  assert.ok(frags.filter((f) => f.kb_id === 'modelo-de-riesgo').every((f) => !f.publico));
  assert.ok(docs.filter((d) => d.meta.tipo === 'norma' || d.meta.tipo === 'guia').every((d) => d.meta.url), 'normas y guías con enlace');
});

// ------------------------------------------------------------------ permisos
test('permisos: solo Prevención edita; Ciudadanía solo ve documentos públicos', () => {
  assert.equal(puede('funcionario', 'kb_editar'), true);
  assert.equal(puede('campo', 'kb_editar'), false);
  assert.equal(puede('publico', 'kb_ver'), false);
  const interno = { tipo: 'kb', publico: false };
  const inmueble = { tipo: 'inmueble', publico: false };
  assert.equal(puedeVerDoc('publico', interno), false);
  assert.equal(puedeVerDoc('publico', { tipo: 'kb', publico: true }), true);
  assert.equal(puedeVerDoc('campo', interno), true);
  assert.equal(puedeVerDoc('campo', inmueble), false);
  assert.equal(puedeVerDoc('funcionario', inmueble), true);
});

// ------------------------------------------------------------------ API y chat de punta a punta (IA=off)
let server, url, datos;
before(async () => {
  const { cargarTodo } = await import('../server/datos/index.js');
  const { crearRutas } = await import('../server/api/rutas.js');
  const { rolDe } = await import('../server/api/privacidad.js');
  const { iniciarIA } = await import('../server/ia/index.js');
  datos = await cargarTodo();
  // Un protocolo interno con una palabra única: nunca debe aparecer en una respuesta para Ciudadanía.
  fs.writeFileSync(path.join(KB, 'protocolo-interno.md'),
    `---\ntitulo: Protocolo interno de evacuación ${SECRETO}\ntipo: protocolo\nvisibilidad: interna\n---\n\n## Evacuación\nPunto de encuentro reservado ${SECRETO} para el equipo de prevención y la policía.\n`);
  await iniciarIA(datos); // con IA=off arma el corpus (incluida la base) para la búsqueda por palabras
  const manejar = crearRutas(datos);
  server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try { await manejar(req, res, u, rolDe(req)); } catch (e) { if (!res.headersSent) { res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); } else res.end(); }
  });
  await new Promise((ok) => server.listen(0, ok));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); fs.rmSync(KB, { recursive: true, force: true }); });

const pedir = (ruta, rol, init = {}) => fetch(url + ruta, { ...init, headers: { 'Content-Type': 'application/json', ...(rol ? { 'X-Rol': rol } : {}), ...init.headers } });

test('api kb: Ciudadanía y Campo no pueden ver ni editar; Prevención sí', async () => {
  for (const rol of [null, 'publico', 'campo']) {
    assert.equal((await pedir('/api/kb', rol)).status, 403, `GET ${rol}`);
    assert.equal((await pedir('/api/kb', rol, { method: 'POST', body: JSON.stringify({ titulo: 'x', texto: 'y' }) })).status, 403, `POST ${rol}`);
    assert.equal((await pedir('/api/kb/ley-1523-2012', rol, { method: 'PUT', body: JSON.stringify({ visibilidad: 'interna' }) })).status, 403, `PUT ${rol}`);
    assert.equal((await pedir('/api/kb/ley-1523-2012', rol, { method: 'DELETE' })).status, 403, `DELETE ${rol}`);
  }
  const r = await pedir('/api/kb', 'funcionario');
  assert.equal(r.status, 200);
  const l = await r.json();
  assert.ok(l.documentos.some((d) => d.id === 'protocolo-interno' && d.visibilidad === 'interna'));
  assert.equal(l.indice.estado, 'solo_palabras');
});

test('api kb: crear, subir, editar, eliminar con usuario en el registro', async () => {
  const h = { 'X-Usuario': 'Ana Prevención' };
  let r = await pedir('/api/kb', 'funcionario', { method: 'POST', headers: h, body: JSON.stringify({ titulo: 'Plan de contingencia lluvias', tipo: 'plan', visibilidad: 'publica', texto: '## Fase 1\nActivar el PMU.' }) });
  assert.equal(r.status, 201);
  const { documento } = await r.json();
  assert.equal(documento.id, 'plan-de-contingencia-lluvias');

  r = await pedir('/api/kb', 'funcionario', { method: 'POST', headers: h, body: JSON.stringify({ archivo: { nombre: 'acta_comite.md', base64: Buffer.from('# Acta del comité\nSe aprobó el plan.').toString('base64') } }) });
  assert.equal(r.status, 201);
  const sub = (await r.json()).documento;
  assert.equal(sub.titulo, 'Acta del comité');
  assert.equal(sub.visibilidad, 'interna', 'lo subido queda interno hasta que alguien lo publique');
  assert.ok(fs.existsSync(path.join(KB, '_originales', `${sub.id}.md`)));

  assert.equal((await pedir('/api/kb', 'funcionario', { method: 'POST', body: JSON.stringify({ archivo: { nombre: 'x.exe', base64: 'AA==' } }) })).status, 415);
  assert.equal((await pedir('/api/kb', 'funcionario', { method: 'POST', body: JSON.stringify({ titulo: 'x', tipo: 'poema', texto: 'y' }) })).status, 400);

  r = await pedir(`/api/kb/${documento.id}`, 'funcionario', { method: 'PUT', headers: h, body: JSON.stringify({ activo: false }) });
  assert.equal((await r.json()).documento.activo, false);
  assert.equal((await pedir(`/api/kb/${documento.id}`, 'funcionario', { method: 'DELETE', headers: h })).status, 200);
  assert.equal((await pedir(`/api/kb/${documento.id}`, 'funcionario')).status, 404);

  const { registro } = await (await pedir(`/api/kb/registro?id=${documento.id}`, 'funcionario')).json();
  assert.deepEqual(registro.map((x) => x.accion), ['eliminar', 'desactivar', 'crear']);
  assert.ok(registro.every((x) => x.usuario === 'Ana Prevención' && x.rol === 'funcionario'));
});

test('chat: un documento interno nunca aparece para Ciudadanía (preguntar y /api/chat)', async () => {
  const { tareas } = await import('../server/ia/index.js');
  const pregunta = `¿Cuál es el punto de encuentro de evacuación ${SECRETO}?`;
  const pub = await tareas.preguntar(datos, pregunta, 'publico');
  // La pregunta misma trae la palabra; lo que no puede traerla es lo que sale de la base.
  assert.ok(!JSON.stringify(pub.fuentes).includes(SECRETO), 'no está en las fuentes');
  assert.ok(!pub.usuario.split('PREGUNTA:')[0].includes(SECRETO), 'no está en el contexto del prompt');
  assert.ok(!pub.plantilla().includes(SECRETO), 'no está en la respuesta de respaldo');
  const fun = await tareas.preguntar(datos, pregunta, 'funcionario');
  assert.ok(fun.fuentes.some((f) => f.kb_id === 'protocolo-interno'), 'Prevención sí lo ve');

  const cuerpo = JSON.stringify({ messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: pregunta }] }] });
  const txtPub = await (await pedir('/api/chat', 'publico', { method: 'POST', body: cuerpo })).text();
  assert.ok(!txtPub.includes(SECRETO), 'el chat público no lo menciona');
  const txtFun = await (await pedir('/api/chat', 'funcionario', { method: 'POST', body: cuerpo })).text();
  assert.ok(txtFun.includes(SECRETO), 'el chat de Prevención sí lo cita');

  // Al volverlo público desde la API, Ciudadanía empieza a verlo (reindexado al instante).
  await pedir('/api/kb/protocolo-interno', 'funcionario', { method: 'PUT', body: JSON.stringify({ visibilidad: 'publica' }) });
  assert.ok((await tareas.preguntar(datos, pregunta, 'publico')).fuentes.some((f) => f.kb_id === 'protocolo-interno'));
});

test('chat: las respuestas sobre normas citan la base con su enlace', async () => {
  const { tareas } = await import('../server/ia/index.js');
  const t = await tareas.preguntar(datos, '¿Qué dice el Decreto 1807 sobre riesgo mitigable y no mitigable?', 'publico');
  const f = t.fuentes.find((x) => x.kb_id === 'decreto-1807-2014');
  assert.ok(f, 'cita el Decreto 1807');
  assert.match(f.url, /^https:\/\/normas\.cra\.gov\.co/);
});
