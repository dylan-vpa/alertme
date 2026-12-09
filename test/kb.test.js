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

// ------------------------------------------------------------------ más formatos (Excel, CSV, HTML, PowerPoint)
test('kb: Excel → una tabla Markdown por hoja, con fechas, fórmulas y celdas con «|»', async () => {
  const { default: ExcelJS } = await import('exceljs');
  const libro = new ExcelJS.Workbook();
  const h = libro.addWorksheet('Albergues');
  h.addRow(['Albergue', 'Barrio', 'Capacidad', 'Apertura']);
  h.addRow(['Colegio La Paz', 'La Paz | Norte', 120, new Date(Date.UTC(2026, 9, 1))]);
  h.addRow(['Coliseo', 'Rebolo', 300, null]);
  h.getCell('C4').value = { formula: 'SUM(C2:C3)', result: 420 };
  libro.addWorksheet('Vacía');
  libro.addWorksheet('Oculta', { state: 'hidden' }).addRow(['no debe salir']);
  const c = libro.addWorksheet('Contactos');
  c.getCell('B3').value = 'Entidad'; c.getCell('C3').value = 'Línea';
  c.getCell('B4').value = 'Bomberos'; c.getCell('C4').value = 119;

  const r = await aMarkdown('albergues.xlsx', Buffer.from(await libro.xlsx.writeBuffer()));
  assert.equal(r.formato, 'xlsx');
  assert.equal(r.hojas, 2, 'la hoja vacía y la oculta no cuentan');
  assert.match(r.markdown, /^## Albergues\n\n\| Albergue \| Barrio \| Capacidad \| Apertura \|\n\| --- \| --- \| --- \| --- \|/);
  assert.match(r.markdown, /\| Colegio La Paz \| La Paz \\\| Norte \| 120 \| 2026-10-01 \|/);
  assert.match(r.markdown, /\|  \|  \| 420 \|  \|/, 'la fórmula sale con su resultado');
  assert.match(r.markdown, /## Contactos\n\n\| Entidad \| Línea \|\n\| --- \| --- \|\n\| Bomberos \| 119 \|/, 'se recortan filas y columnas vacías');
  assert.ok(!r.markdown.includes('no debe salir'));

  // Al trocear una tabla larga, cada fragmento repite el encabezado.
  const larga = `## Hoja\n\n| Zona | Personas |\n| --- | --- |\n${Array.from({ length: 80 }, (_, i) => `| ZI-${String(i).padStart(2, '0')} | ${i * 7} |`).join('\n')}`;
  const f = trocear(larga);
  assert.ok(f.length > 1);
  assert.ok(f.every((x) => x.texto.startsWith('| Zona | Personas |')), 'encabezado en cada fragmento');
  assert.ok(f.every((x) => !x.texto.includes('---')));
});

test('kb: CSV, HTML y PowerPoint se convierten; XLS antiguo pide guardarlo como XLSX', async () => {
  const csv = await aMarkdown('censo.csv', Buffer.from('﻿barrio;personas\r\n"La Paz; sector 2";"1.200"\r\nRebolo;30\r\n'));
  assert.equal(csv.markdown, '## censo\n\n| barrio | personas |\n| --- | --- |\n| La Paz; sector 2 | 1.200 |\n| Rebolo | 30 |');

  const html = await aMarkdown('guia.html', Buffer.from('<html><head><title>Guía de albergues</title><style>p{}</style></head><body><h2>Antes</h2><p>Ver <a href="https://ungrd.gov.co">UNGRD</a> &amp; más.</p><table><tr><th>A</th><th>B</th></tr><tr><td>1 &lt; 2</td><td>x</td></tr></table><script>alert(1)</script></body></html>'));
  assert.equal(html.titulo, 'Guía de albergues');
  assert.equal(html.markdown, '## Antes\n\nVer [UNGRD](https://ungrd.gov.co) & más.\n\n| A | B |\n| --- | --- |\n| 1 < 2 | x |');

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const diapo = (t) => `<p:sld><p:txBody><a:p><a:r><a:t>${t[0]}</a:t></a:r></a:p><a:p><a:r><a:t>${t[1]}</a:t></a:r><a:r><a:t> (sí)</a:t></a:r></a:p></p:txBody></p:sld>`;
  zip.file('ppt/slides/slide2.xml', diapo(['Evacuación', 'Salir por la ruta 2']));
  zip.file('ppt/slides/slide1.xml', diapo(['Plan de contingencia', 'Activar el PMU']));
  const ppt = await aMarkdown('plan.pptx', await zip.generateAsync({ type: 'nodebuffer' }));
  assert.equal(ppt.markdown, '## Diapositiva 1: Plan de contingencia\n\nActivar el PMU (sí)\n\n## Diapositiva 2: Evacuación\n\nSalir por la ruta 2 (sí)');

  await assert.rejects(aMarkdown('viejo.xls', Buffer.from('x')), /\.xlsx o \.csv/);
  await assert.rejects(aMarkdown('vacio.csv', Buffer.from('\n\n')), /No se encontró texto/);
});

test('api kb: la vista previa convierte sin guardar; guardar usa el texto revisado', async () => {
  const archivo = { nombre: 'turnos.csv', base64: Buffer.from('turno;responsable\nnoche;Ana\n').toString('base64') };
  assert.equal((await pedir('/api/kb/convertir', 'publico', { method: 'POST', body: JSON.stringify({ archivo }) })).status, 403);
  const antes = fs.readdirSync(KB).length;
  const r = await pedir('/api/kb/convertir', 'funcionario', { method: 'POST', body: JSON.stringify({ archivo }) });
  assert.equal(r.status, 200);
  const p = await r.json();
  assert.equal(p.formato, 'csv');
  assert.equal(p.hojas, 1);
  assert.match(p.markdown, /\| noche \| Ana \|/);
  assert.equal(fs.readdirSync(KB).length, antes, 'la vista previa no escribe nada');

  const g = await pedir('/api/kb', 'funcionario', { method: 'POST', body: JSON.stringify({ archivo, titulo: 'Turnos del PMU', texto: `${p.markdown}\n\nRevisado por el comité.` }) });
  const { documento } = await g.json();
  assert.equal(documento.titulo, 'Turnos del PMU');
  assert.match(documento.texto, /Revisado por el comité\.$/);
  assert.ok(fs.existsSync(path.join(KB, '_originales', `${documento.id}.csv`)));
});

test('reindexado: al editar el Markdown, el chat usa el texto nuevo y olvida el viejo', async () => {
  const { tareas } = await import('../server/ia/index.js');
  const { estadoIndiceKb } = await import('../server/kb/index.js');
  const r = await pedir('/api/kb', 'funcionario', { method: 'POST', body: JSON.stringify({ titulo: 'Protocolo de albergues', tipo: 'protocolo', visibilidad: 'publica', texto: '## Apertura\nEl albergue TURQUESA-11 abre con alerta naranja.' }) });
  const { documento } = await r.json();
  const fuentes = async (q) => (await tareas.preguntar(datos, q, 'publico')).fuentes.filter((f) => f.kb_id === documento.id);
  assert.ok((await fuentes('¿Cuándo abre el albergue TURQUESA-11?')).length, 'el texto original está en el índice');

  const antes = estadoIndiceKb().ultima;
  await new Promise((ok) => setTimeout(ok, 5));
  // Así guarda el editor: Markdown completo (con tabla) por PUT.
  const nuevo = '## Apertura\n\nEl albergue CORAL-22 abre con alerta roja.\n\n| Albergue | Cupos |\n| --- | --- |\n| CORAL-22 | 150 |';
  const e = await pedir(`/api/kb/${documento.id}`, 'funcionario', { method: 'PUT', body: JSON.stringify({ texto: nuevo }) });
  const { indice } = await e.json();
  assert.notEqual(indice.ultima, antes, 'se reindexó tras el cambio');
  assert.equal(indice.estado, 'solo_palabras');

  const nuevas = await fuentes('¿Cuántos cupos tiene el albergue CORAL-22?');
  assert.ok(nuevas.length, 'el texto editado ya responde');
  assert.ok(nuevas.some((f) => f.extracto.includes('| CORAL-22 | 150 |')), 'la tabla editada llega al chat');
  assert.ok(!(await fuentes('¿Cuándo abre el albergue TURQUESA-11?')).some((f) => f.extracto.includes('TURQUESA-11')), 'el texto viejo salió del índice');
});

// ------------------------------------------------------------------ OCR (QVAC) para escaneos e imágenes
/** PDF de una página sin texto (como un escaneo). */
function pdfSinTexto(n = 1) {
  const kids = Array.from({ length: n }, (_, i) => `${4 + i} 0 R`).join(' ');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`, '<< /Length 0 >>\nstream\n\nendstream',
    ...Array.from({ length: n }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 3 0 R >>')];
  let s = '%PDF-1.4\n'; const off = [];
  objs.forEach((o, i) => { off.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = s.length;
  s += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(s, 'latin1');
}
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

test('ocr: PDF escaneado e imágenes pasan por el OCR local y quedan por página', async (t) => {
  const { usarOCR } = await import('../server/kb/convertir.js');
  t.after(() => usarOCR(null));
  const llamadas = [];
  usarOCR(async (buffer, opciones) => {
    llamadas.push(opciones);
    return opciones.tipo === 'pdf'
      ? { disponible: true, motor: 'QVAC OCR', ms: 12, paginas: [{ n: 2, texto: 'Ruta de evacuación B' }, { n: 1, texto: 'Acta del comité' }] }
      : { disponible: true, motor: 'QVAC OCR', ms: 5, paginas: [{ n: 1, texto: 'Aviso: albergue en el colegio' }] };
  });
  const pdf = await aMarkdown('acta.pdf', pdfSinTexto());
  assert.equal(pdf.markdown, '## Página 1\n\nActa del comité\n\n## Página 2\n\nRuta de evacuación B');
  assert.deepEqual(pdf.ocr, { motor: 'QVAC OCR', ms: 12, paginas: 2, total: 1 });
  const img = await aMarkdown('aviso.JPG', PNG);
  assert.equal(img.markdown, 'Aviso: albergue en el colegio');
  assert.deepEqual(llamadas, [{ tipo: 'pdf', nombre: 'acta.pdf' }, { tipo: 'imagen', nombre: 'aviso.JPG' }]);

  // El OCR solo se usa cuando el PDF no trae texto.
  llamadas.length = 0;
  const { markdown } = await aMarkdown('nota.md', Buffer.from('# Nota'));
  assert.equal(markdown, '# Nota');
  assert.equal(llamadas.length, 0);
});

test('ocr: sin modelo responde 415 con mensaje claro; un fallo real es 422', async (t) => {
  const { usarOCR } = await import('../server/kb/convertir.js');
  t.after(() => usarOCR(null));
  const subir = (nombre, buf) => pedir('/api/kb/convertir', 'funcionario', { method: 'POST', body: JSON.stringify({ archivo: { nombre, base64: buf.toString('base64') } }) });

  usarOCR(async () => ({ disponible: false, motivo: 'el modelo de OCR aún se está descargando' }));
  let r = await subir('escaneo.pdf', pdfSinTexto());
  assert.equal(r.status, 415);
  assert.match((await r.json()).error, /parece escaneado.*OCR local no está disponible \(el modelo de OCR aún se está descargando\)/);
  r = await subir('foto.png', PNG);
  assert.equal(r.status, 415);
  assert.match((await r.json()).error, /imágenes necesitan OCR/);

  usarOCR(async () => { throw Object.assign(new Error('imagen corrupta'), { code: 'OCR_ERROR' }); });
  r = await subir('foto.png', PNG);
  assert.equal(r.status, 422);
  assert.match((await r.json()).error, /El OCR no pudo leer el archivo: imagen corrupta/);

  usarOCR(async () => ({ disponible: true, paginas: [{ n: 1, texto: '  ' }] }));
  assert.equal((await subir('foto.png', PNG)).status, 422);

  usarOCR(async () => ({ disponible: true, motor: 'QVAC OCR', paginas: [{ n: 1, texto: 'Plan de evacuación' }] }));
  r = await subir('plan.png', PNG);
  assert.equal(r.status, 200);
  const p = await r.json();
  assert.equal(p.markdown, 'Plan de evacuación');
  assert.equal(p.ocr.motor, 'QVAC OCR');
  assert.equal(p.titulo, 'plan');
});

test('ocr: con el ocr.js real de QVAC (IA=off, sin modelo) el PDF escaneado y la imagen dan 415 con el motivo', async () => {
  const { usarOCR } = await import('../server/kb/convertir.js');
  usarOCR(null); // el módulo real: server/ia/ocr.js
  assert.ok(fs.existsSync(path.join(ROOT, 'server/ia/ocr.js')), 'server/ia/ocr.js está en el repositorio');
  const { extraerTextoOCR } = await import('../server/ia/ocr.js');
  const real = await extraerTextoOCR(PNG, { tipo: 'imagen', nombre: 'foto.png' });
  assert.equal(real.disponible, false, 'sin modelo descargado (o con IA=off) no lanza: responde no disponible');
  for (const [nombre, buf] of [['escaneo.pdf', pdfSinTexto()], ['foto.png', PNG], ['foto.bmp', PNG]]) {
    await assert.rejects(aMarkdown(nombre, buf), (e) => e.status === 415 && e.code === 'OCR_NO_DISPONIBLE' && e.message.includes(real.motivo), nombre);
  }
});

test('ocr: WEBP, TIFF y otras imágenes se rechazan antes del OCR pidiendo PNG o JPG', async (t) => {
  const { usarOCR } = await import('../server/kb/convertir.js');
  t.after(() => usarOCR(null));
  let llamado = false;
  usarOCR(async () => { llamado = true; return { disponible: true, paginas: [{ n: 1, texto: 'x' }] }; });
  for (const nombre of ['mapa.webp', 'plano.tif', 'plano.TIFF', 'foto.heic']) {
    await assert.rejects(aMarkdown(nombre, PNG), /Convierta la imagen .* a PNG o JPG/, nombre);
  }
  assert.equal(llamado, false, 'no se llama al OCR');
  const r = await pedir('/api/kb/convertir', 'funcionario', { method: 'POST', body: JSON.stringify({ archivo: { nombre: 'mapa.webp', base64: PNG.toString('base64') } }) });
  assert.equal(r.status, 415);
});
test('ocr: si el OCR lee menos páginas que el PDF (tope OCR_MAX_PAGINAS), el texto lo avisa', async (t) => {
  const { usarOCR } = await import('../server/kb/convertir.js');
  t.after(() => usarOCR(null));
  usarOCR(async () => ({ disponible: true, motor: 'QVAC OCR', ms: 3, paginas: [{ n: 1, texto: 'Uno' }, { n: 2, texto: 'Dos' }] }));
  const r = await aMarkdown('largo.pdf', pdfSinTexto(3));
  assert.deepEqual(r.ocr, { motor: 'QVAC OCR', ms: 3, paginas: 2, total: 3 });
  assert.match(r.markdown, /> Nota: el OCR leyó 2 de 3 páginas\. Las páginas 3 a 3 no están en este documento\.$/);
  const completo = await aMarkdown('corto.pdf', pdfSinTexto(2));
  assert.doesNotMatch(completo.markdown, /Nota:/);
});
