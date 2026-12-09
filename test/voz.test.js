// Voz, reranking, OCR y robustez de la IA local: utilidades puras, fallback cuando el modelo no está
// descargado (o IA=off) y forma de las respuestas de la API. No carga ni descarga ningún modelo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KB = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-voz-'));
for (const f of fs.readdirSync(path.join(ROOT, 'data/kb'))) if (f.endsWith('.md')) fs.copyFileSync(path.join(ROOT, 'data/kb', f), path.join(KB, f));
const VACIA = fs.mkdtempSync(path.join(os.tmpdir(), 'qvac-vacia-'));
process.env.KB_DIR = KB;
process.env.IA = 'off';
delete process.env.IA_PERMITIR_DESCARGA;

const audio = await import('../server/ia/audio.js');
const catalogo = await import('../server/ia/catalogo.js');
const errores = await import('../server/ia/errores.js');
const { textoParaVoz, limpiarTranscripcion } = await import('../server/ia/voz.js');
const { extraerTextoOCR, firma } = await import('../server/ia/ocr.js');
const rerank = await import('../server/ia/rerank.js');

// ------------------------------------------------------------------ audio
const tono = (tasa, seg, canales = 1) => {
  const n = Math.round(tasa * seg);
  const m = new Int16Array(n * canales);
  for (let i = 0; i < n; i++) for (let c = 0; c < canales; c++) m[i * canales + c] = Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / tasa));
  return m;
};

test('audio: WAV ida y vuelta y conversión a mono 16 kHz para Whisper', () => {
  const wav = audio.crearWav(tono(16000, 1), 16000);
  const w = audio.leerWav(wav);
  assert.equal(w.tasa, 16000);
  assert.equal(w.canales, 1);
  assert.ok(Math.abs(w.segundos - 1) < 0.01);
  const { pcm, segundos } = audio.wavParaWhisper(wav);
  assert.equal(pcm.length, 16000 * 2);
  assert.equal(segundos, 1);
});

test('audio: 48 kHz estéreo se remuestrea a 16 kHz mono', () => {
  // cabecera estéreo a mano: crearWav es mono, así que se arma el WAV de 2 canales aquí
  const m = tono(48000, 0.5, 2);
  const datos = Buffer.from(m.buffer);
  const h = audio.cabeceraWav(datos.length, 48000);
  h.writeUInt16LE(2, 22); h.writeUInt32LE(48000 * 4, 28); h.writeUInt16LE(4, 32);
  const { pcm, segundos } = audio.wavParaWhisper(Buffer.concat([h, datos]));
  assert.equal(segundos, 0.5);
  assert.ok(Math.abs(pcm.length / 2 - 8000) <= 1);
});

test('audio: rechaza lo que no es WAV, audios vacíos y demasiado largos', () => {
  assert.throws(() => audio.leerWav(Buffer.from('OggS esto no es wav ni de lejos, relleno relleno relleno')), (e) => e.status === 415);
  assert.throws(() => audio.wavParaWhisper(audio.crearWav(tono(16000, 0.05), 16000)), (e) => e.status === 400);
  assert.throws(() => audio.wavParaWhisper(audio.crearWav(tono(8000, 3), 8000), { maxSegundos: 2 }), (e) => e.status === 413);
});

// ------------------------------------------------------------------ catálogo
test('catálogo: nombre en caché como el SDK (verificado con Qwen3 1.7B ya descargado)', () => {
  assert.equal(catalogo.archivoEnCache(catalogo.CATALOGO.qwen3_1_7b.archivos[0]), 'f7cce66406dee646_Qwen3-1.7B-Q4_0.gguf');
  assert.match(catalogo.archivoEnCache(catalogo.RERANK_BGE_M3), /^[0-9a-f]{16}_bge-reranker-v2-m3-Q4_K_M\.gguf$/);
});

test('catálogo: cada modelo nuevo tiene tamaño de descarga conocido', () => {
  for (const id of ['whisper_es_tiny', 'whisper_small', 'supertonic2', 'chatterbox_ml', 'rerank_bge_m3', 'ocr_doctr', 'ocr_easyocr', 'qwen3_4b']) {
    const m = catalogo.CATALOGO[id];
    assert.ok(m.bytes > 1e6, `${id} sin tamaño`);
    assert.ok(m.archivos.every((a) => a.expectedSize > 0), `${id}: un archivo sin expectedSize`);
  }
});

test('catálogo: sin el archivo en disco no se carga (ni se descarga) y explica el motivo', async () => {
  process.env.QVAC_MODELOS_DIR = VACIA;
  delete process.env.IA;
  try {
    const d = catalogo.disponibilidad('whisper_es_tiny');
    assert.equal(d.disponible, false);
    assert.match(d.motivo, /no está descargado/);
    assert.match(d.motivo, /MB/);
    let llamado = false;
    await assert.rejects(catalogo.asegurar('whisper_es_tiny', async () => { llamado = true; return 'x'; }), (e) => e instanceof errores.NoDisponible && e.status === 503);
    assert.equal(llamado, false, 'no debe intentar cargar (loadModel descargaría)');
    assert.equal(catalogo.estadoModelo('whisper_es_tiny').estado, 'no_descargado');
  } finally { process.env.IA = 'off'; delete process.env.QVAC_MODELOS_DIR; }
});

test('catálogo: elección por variables de entorno', () => {
  assert.equal(catalogo.elegido('voz_a_texto'), 'whisper_es_tiny');
  process.env.IA_STT_MODELO = 'small'; assert.equal(catalogo.elegido('voz_a_texto'), 'whisper_small'); delete process.env.IA_STT_MODELO;
  process.env.IA_TTS_MODELO = 'chatterbox'; assert.equal(catalogo.elegido('texto_a_voz'), 'chatterbox_ml'); delete process.env.IA_TTS_MODELO;
  assert.equal(catalogo.elegido('texto_a_voz'), 'supertonic2');
  assert.equal(catalogo.elegido('ocr'), 'ocr_doctr');
});

// ------------------------------------------------------------------ errores
test('errores: los tipos de QVAC se traducen a español y dicen si reintentar', () => {
  const e = (name, message = 'x') => Object.assign(new Error(message), { name });
  assert.equal(errores.traducirError(e('ContextOverflowError')).reintentar, 'recortar');
  assert.equal(errores.traducirError(e('WorkerCrashedError')).reintentar, 'recargar');
  assert.equal(errores.traducirError(e('ModelHandleInvalidatedError')).reintentar, 'recargar');
  assert.equal(errores.traducirError(e('Error', 'worker crashed with code 3')).tipo, 'WorkerCrashedError');
  assert.equal(errores.traducirError(e('RaroError')).codigo, 'desconocido');
  assert.match(errores.mensajeAmable(e('WorkerCrashedError')), /motor de IA local/);
});

test('errores: conReintento reintenta una sola vez y solo si es reintentable', async () => {
  let n = 0, antes = 0;
  const r = await errores.conReintento(async (i) => { n++; if (i === 0) throw Object.assign(new Error('x'), { name: 'WorkerCrashedError' }); return 'ok'; }, { antes: async () => { antes++; } });
  assert.equal(r, 'ok'); assert.equal(n, 2); assert.equal(antes, 1);
  n = 0;
  await assert.rejects(errores.conReintento(async () => { n++; throw Object.assign(new Error('x'), { name: 'WorkerCrashedError' }); }));
  assert.equal(n, 2, 'no más de un reintento');
  n = 0;
  await assert.rejects(errores.conReintento(async () => { n++; throw new Error('cualquiera'); }));
  assert.equal(n, 1, 'un error no tipado no se reintenta');
  n = 0;
  await assert.rejects(errores.conReintento(async () => { n++; throw Object.assign(new Error('x'), { name: 'ContextOverflowError' }); }, { puedeReintentar: () => false }));
  assert.equal(n, 1, 'si ya se mostró texto no se reintenta');
  await assert.rejects(errores.conReintento(async () => { throw new errores.Cancelado(''); }), errores.Cancelado);
});

// ------------------------------------------------------------------ texto para voz
test('voz: el texto que se lee no lleva citas, Markdown ni enlaces', () => {
  const t = textoParaVoz('## Zona Z01\n**66 personas** en riesgo crítico [1].\n- Ver https://ejemplo.org/x [2, 3]');
  assert.ok(!/[[\]*#]|https?:/.test(t), t);
  assert.match(t, /66 personas en riesgo crítico/);
  assert.equal(limpiarTranscripcion(' [BLANK_AUDIO] hola  (música) mundo '), 'hola mundo');
});

// ------------------------------------------------------------------ OCR
test('ocr: sin modelo responde { disponible: false, motivo } sin lanzar', async () => {
  const r = await extraerTextoOCR(Buffer.from('%PDF-1.4 ...'), { tipo: 'pdf', nombre: 'escaneo.pdf' });
  assert.equal(r.disponible, false);
  assert.match(r.motivo, /apagada|descargado/);
  process.env.QVAC_MODELOS_DIR = VACIA; delete process.env.IA;
  try {
    const r2 = await extraerTextoOCR(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), { tipo: 'imagen', nombre: 'foto.png' });
    assert.deepEqual(Object.keys(r2).sort(), ['disponible', 'motivo']);
    assert.match(r2.motivo, /no está descargado/);
  } finally { process.env.IA = 'off'; delete process.env.QVAC_MODELOS_DIR; }
});

test('ocr: reconoce el formato por los bytes', () => {
  assert.equal(firma(Buffer.from('%PDF-1.7')), 'pdf');
  assert.equal(firma(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
  assert.equal(firma(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'webp');
  assert.equal(firma(Buffer.from('hola')), null);
});

// ------------------------------------------------------------------ rerank
test('rerank: sin modelo no se activa y deja el orden de GTE', async () => {
  assert.equal(rerank.activo(), false);
  assert.equal(await rerank.reordenar('pregunta', [{ texto: 'a' }, { texto: 'b' }]), null);
  process.env.IA_RERANK_K = '7'; process.env.IA_RERANK_UMBRAL = '0.5';
  assert.deepEqual({ k: rerank.config().k, umbral: rerank.config().umbral }, { k: 7, umbral: 0.5 });
  delete process.env.IA_RERANK_K; delete process.env.IA_RERANK_UMBRAL;
  assert.equal(rerank.config().umbral, null);
});

// ------------------------------------------------------------------ API
let server, url;
before(async () => {
  const { cargarTodo } = await import('../server/datos/index.js');
  const { crearRutas } = await import('../server/api/rutas.js');
  const { rolDe } = await import('../server/api/privacidad.js');
  const { iniciarIA } = await import('../server/ia/index.js');
  const datos = await cargarTodo();
  await iniciarIA(datos);
  const manejar = crearRutas(datos);
  server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try { await manejar(req, res, u, rolDe(req)); } catch (e) { if (!res.headersSent) { res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); } else res.end(); }
  });
  await new Promise((ok) => server.listen(0, ok));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.close(); fs.rmSync(KB, { recursive: true, force: true }); fs.rmSync(VACIA, { recursive: true, force: true }); });

const ROLES = ['funcionario', 'campo', 'publico'];

test('api: /api/voz/estado responde a todos los roles con la misma forma', async () => {
  for (const rol of ROLES) {
    const r = await fetch(`${url}/api/voz/estado`, { headers: { 'X-Rol': rol } });
    assert.equal(r.status, 200);
    const j = await r.json();
    for (const k of ['transcribir', 'hablar']) {
      assert.equal(j[k].disponible, false);
      assert.equal(typeof j[k].motivo, 'string');
      assert.equal(typeof j[k].modelo, 'string');
    }
    assert.match(j.nota_llamadas, /no llama ni envía nada/);
    assert.doesNotMatch(j.nota_llamadas, /simulad/i, 'la interfaz no habla de «simulado»');
  }
});

test('api: transcribir sin modelo → 503 { disponible: false, motivo } para todos los roles', async () => {
  const wav = audio.crearWav(tono(16000, 1), 16000);
  for (const rol of ROLES) {
    const r = await fetch(`${url}/api/voz/transcribir`, { method: 'POST', headers: { 'X-Rol': rol, 'Content-Type': 'audio/wav' }, body: wav });
    assert.equal(r.status, 503);
    const j = await r.json();
    assert.equal(j.disponible, false);
    assert.ok(j.motivo);
  }
});

test('api: hablar sin modelo → 503; sin texto → 400', async () => {
  const r = await fetch(`${url}/api/voz/hablar`, { method: 'POST', headers: { 'X-Rol': 'publico', 'Content-Type': 'application/json' }, body: JSON.stringify({ texto: 'Alerta por lluvia', uso: 'alerta' }) });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).disponible, false);
  const r2 = await fetch(`${url}/api/voz/hablar`, { method: 'POST', headers: { 'X-Rol': 'publico', 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
  assert.equal(r2.status, 400);
});

test('api: la card QVAC trae modelos, RAM y modelo elegido, sin rutas ni secretos', async () => {
  const r = await fetch(`${url}/api/servicios`, { headers: { 'X-Rol': 'funcionario' } });
  assert.equal(r.status, 200);
  const { ia } = await r.json();
  assert.ok(Array.isArray(ia.modelos) && ia.modelos.length >= 8);
  const estados = new Set(['no_descargado', 'no_cargado', 'cargando', 'listo', 'error', 'apagado']);
  for (const m of ia.modelos) {
    assert.ok(estados.has(m.estado), `${m.id}: estado ${m.estado}`);
    assert.equal(typeof m.experimental, 'boolean');
    assert.equal(typeof m.tamano_mb, 'number');
  }
  assert.equal(ia.llm_elegido.id, 'qwen3_1_7b');
  assert.equal(typeof ia.recursos.ram_total_gb, 'number');
  assert.ok(ia.variables.some((v) => v.nombre === 'IA_RERANK_K'));
  const txt = JSON.stringify(ia);
  assert.ok(!/\.qvac|[A-Z]:\\\\|\/home\//.test(txt), 'no expone rutas del disco');
  // El rol público no ve la card.
  assert.equal((await fetch(`${url}/api/servicios`, { headers: { 'X-Rol': 'publico' } })).status, 403);
});

// ------------------------------------------------------------------ QVAC Fabric (proveedor opcional)
test('fabric: apagado por defecto; con fabric genera por SSE y nunca expone el token', async () => {
  const { proveedor, estadoFabric, generarFabric, _permitirDestinoPrueba } = await import('../server/ia/fabric.js');
  assert.equal(proveedor(), 'local');
  let auth = null;
  // Servidor falso solo en loopback, dentro de la prueba.
  const falso = http.createServer((req, res) => {
    auth = req.headers.authorization;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: {"choices":[{"delta":{"content":"Hola "}}]}\n\n');
    res.end('data: {"choices":[{"delta":{"content":"mundo"}}]}\n\ndata: [DONE]\n\n');
  });
  await new Promise((ok) => falso.listen(0, '127.0.0.1', ok));
  const TOKEN = 'tok-SECRETO-123';
  Object.assign(process.env, { QVAC_PROVEEDOR: 'fabric', QVAC_FABRIC_URL: `http://127.0.0.1:${falso.address().port}`, QVAC_FABRIC_TOKEN: TOKEN });
  _permitirDestinoPrueba(process.env.QVAC_FABRIC_URL); // en producción solo https://64.226.114.64
  try {
    assert.deepEqual(estadoFabric(), { proveedor: 'fabric', url_configurada: true, url_valida: true, motivo: null, token_configurado: true, listo: true });
    const trozos = [];
    const t = await generarFabric({ history: [{ role: 'user', content: 'hola' }], onDelta: (d) => trozos.push(d) });
    assert.equal(t, 'Hola mundo');
    assert.deepEqual(trozos, ['Hola ', 'mundo']);
    assert.equal(auth, `Bearer ${TOKEN}`);
    const txt = await (await fetch(`${url}/api/servicios`, { headers: { 'X-Rol': 'funcionario' } })).text();
    assert.ok(!txt.includes(TOKEN), 'el token no debe salir en /api/servicios');
    const { ia } = JSON.parse(txt);
    assert.equal(ia.inferencia.texto, 'QVAC Fabric del evento');
    assert.equal(ia.inferencia.token_configurado, true);
  } finally {
    for (const k of ['QVAC_PROVEEDOR', 'QVAC_FABRIC_URL', 'QVAC_FABRIC_TOKEN']) delete process.env[k];
    _permitirDestinoPrueba(null);
    falso.close();
  }
  const { ia } = await (await fetch(`${url}/api/servicios`, { headers: { 'X-Rol': 'funcionario' } })).json();
  assert.equal(ia.inferencia.texto, '100 % QVAC local');
});

test('fabric: con QVAC_FABRIC_CA confía solo en ese certificado y solo en esa conexión', async () => {
  const https = await import('node:https');
  const { generarFabric, _permitirDestinoPrueba } = await import('../server/ia/fabric.js');
  const TLS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/tls');
  const srv = https.createServer({ key: fs.readFileSync(path.join(TLS, 'fijado.key')), cert: fs.readFileSync(path.join(TLS, 'fijado.pem')) }, (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.end('data: {"choices":[{"delta":{"reasoning_content":"pienso…"}}]}\n\ndata: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n');
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const destino = `https://127.0.0.1:${srv.address().port}`;
  Object.assign(process.env, { QVAC_PROVEEDOR: 'fabric', QVAC_FABRIC_URL: destino });
  _permitirDestinoPrueba(destino);
  try {
    process.env.QVAC_FABRIC_CA = path.join(TLS, 'fijado.pem');
    assert.equal(await generarFabric({ history: [] }), 'ok', 'el reasoning_content no se muestra');
    process.env.QVAC_FABRIC_CA = path.join(TLS, 'otro.pem');
    await assert.rejects(generarFabric({ history: [] }), 'otro certificado: se rechaza');
    delete process.env.QVAC_FABRIC_CA;
    await assert.rejects(generarFabric({ history: [] }), 'sin fijar: la verificación TLS normal lo rechaza');
    assert.notEqual(process.env.NODE_TLS_REJECT_UNAUTHORIZED, '0');
  } finally {
    for (const k of ['QVAC_PROVEEDOR', 'QVAC_FABRIC_URL', 'QVAC_FABRIC_CA']) delete process.env[k];
    _permitirDestinoPrueba(null);
    srv.close();
  }
});

test('api: el interruptor de inferencia es solo de Prevención y no elige Fabric sin configurar', async () => {
  const cambiar = (rol, proveedor) => fetch(`${url}/api/ia/proveedor`, { method: 'POST', headers: { 'X-Rol': rol, 'Content-Type': 'application/json' }, body: JSON.stringify({ proveedor }) });
  assert.equal((await cambiar('campo', 'fabric')).status, 403);
  assert.equal((await cambiar('publico', 'fabric')).status, 403);
  delete process.env.QVAC_FABRIC_URL;
  assert.equal((await cambiar('funcionario', 'fabric')).status, 409);
  assert.equal((await cambiar('funcionario', 'nube')).status, 400);
  const r = await cambiar('funcionario', 'local');
  assert.equal(r.status, 200);
  assert.equal((await r.json()).proveedor, 'local');
  const { ia } = await (await fetch(`${url}/api/servicios`, { headers: { 'X-Rol': 'funcionario' } })).json();
  assert.equal(ia.inferencia.fabric_disponible, false);
});
