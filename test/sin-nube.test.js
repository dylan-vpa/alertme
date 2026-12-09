// Regla del reto QVAC: cualquier inferencia enrutada a una API cerrada en la nube descalifica.
// Esta prueba falla si aparece un proveedor de IA en la nube en las dependencias o en el código.
// El paquete `ai` / `@ai-sdk/react` se permite solo para el streaming de la interfaz (sin modelos remotos).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PAQUETES_NUBE = /^(@ai-sdk\/(?!react$|ui-utils$|provider-utils$).+|openai|@anthropic-ai\/.*|@google\/(generative-ai|genai)|@google-cloud\/(vertexai|aiplatform)|@mistralai\/.*|cohere-ai|groq-sdk|@langchain\/.*|langchain|replicate|@huggingface\/inference|ollama|@openrouter\/.*|together-ai|@aws-sdk\/client-bedrock.*|@azure\/openai)$/;
const HOSTS_NUBE = /api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com|aiplatform\.googleapis\.com|openrouter\.ai|api\.groq\.com|api\.mistral\.ai|api\.cohere\.(ai|com)|api-inference\.huggingface\.co|api\.replicate\.com|api\.together\.xyz|bedrock-runtime|openai\.azure\.com/i;
// Funciones del paquete `ai` que llaman a un modelo (no deben usarse: la inferencia va por QVAC).
const LLAMADAS_MODELO = /\b(generateText|streamText|generateObject|streamObject|embedMany|embed)\s*\(/;

function deps(archivo) {
  const p = JSON.parse(fs.readFileSync(path.join(ROOT, archivo), 'utf8'));
  return Object.keys({ ...p.dependencies, ...p.devDependencies, ...p.optionalDependencies });
}

function archivosCodigo(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...archivosCodigo(p));
    else if (/\.(m?js|tsx?)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('sin nube: ninguna dependencia de proveedores de IA en la nube', () => {
  for (const f of ['package.json', 'web/package.json']) {
    const malas = deps(f).filter((d) => PAQUETES_NUBE.test(d));
    assert.deepEqual(malas, [], `${f} tiene dependencias de IA en la nube: ${malas.join(', ')}`);
  }
});

test('sin nube: el código no llama a hosts de IA en la nube ni a modelos vía AI SDK', () => {
  const archivos = ['server', 'web/src', 'scripts'].flatMap((d) => archivosCodigo(path.join(ROOT, d)));
  assert.ok(archivos.length > 20, 'no se encontraron archivos de código');
  for (const f of archivos) {
    const txt = fs.readFileSync(f, 'utf8');
    const rel = path.relative(ROOT, f);
    assert.ok(!HOSTS_NUBE.test(txt), `${rel} menciona un host de IA en la nube`);
    if (/from ['"]ai['"]/.test(txt)) assert.ok(!LLAMADAS_MODELO.test(txt), `${rel} llama a un modelo con el AI SDK`);
  }
});

test('Twilio: api.twilio.com se usa solo como API HTTPS de mensajería, sin inferencia ni redirecciones', async () => {
  const { configuracionTwilio, enviarTwilio } = await import('../server/notificaciones/proveedores.js');
  const telefono = '+12025550101';
  const config = configuracionTwilio({
    NOTIF_MODO: 'prueba', NOTIF_NUMEROS_PRUEBA: telefono,
    TWILIO_ACCOUNT_SID: `AC${'a'.repeat(32)}`, TWILIO_AUTH_TOKEN: 'token-de-prueba',
    TWILIO_FROM_SMS: '+12025550100',
  });
  let llamadas = 0;
  await enviarTwilio({ canal: 'sms', telefono, mensaje: 'Mensaje de prueba' }, config, async (url, init) => {
    llamadas++;
    assert.equal(url.origin, 'https://api.twilio.com');
    assert.match(url.pathname, /^\/2010-04-01\/Accounts\/AC[0-9a-f]{32}\/Messages\.json$/);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.deepEqual([...init.body.keys()], ['From', 'To', 'Body']);
    assert.ok(init.signal instanceof AbortSignal);
    return new Response(null, { status: 201 });
  });
  assert.equal(llamadas, 1);
});

test('QVAC Fabric: solo el servidor del evento, por HTTPS; nunca una API de nube ni datos de hogares', async () => {
  const { destinoFabric, aptaFabric, generarFabric } = await import('../server/ia/fabric.js');
  for (const u of ['https://api.openai.com/v1', 'https://api.anthropic.com', 'https://generativelanguage.googleapis.com',
    'http://64.226.114.64:8080', 'https://64.226.114.64.ejemplo.com', 'https://u:p@64.226.114.64', 'https://localhost:8080', 'no-es-url'])
    assert.equal(destinoFabric(u).ok, false, `debería rechazar ${u}`);
  assert.equal(destinoFabric('https://64.226.114.64').ok, true);

  assert.equal(aptaFabric({ tipo: 'ficha-familia', sistema: '', usuario: '' }), false);
  assert.equal(aptaFabric({ tipo: 'explicar', sistema: '', usuario: '' }), false);
  assert.equal(aptaFabric({ tipo: 'preguntar', sistema: '', usuario: 'Datos de INM-00352: 4 personas' }), false);
  assert.equal(aptaFabric({ tipo: 'chat-zonas', sistema: 'zonas', usuario: 'resumen' }), true);

  // Con un destino no permitido no se hace ninguna petición.
  const antes = { p: process.env.QVAC_PROVEEDOR, u: process.env.QVAC_FABRIC_URL };
  const fetchOriginal = globalThis.fetch;
  let llamadas = 0;
  globalThis.fetch = async () => { llamadas++; throw new Error('no debería llamarse'); };
  try {
    process.env.QVAC_PROVEEDOR = 'fabric'; process.env.QVAC_FABRIC_URL = 'https://api.openai.com/v1';
    await assert.rejects(generarFabric({ history: [] }), { name: 'FabricError' });
    assert.equal(llamadas, 0);
  } finally {
    globalThis.fetch = fetchOriginal;
    for (const [k, v] of [['QVAC_PROVEEDOR', antes.p], ['QVAC_FABRIC_URL', antes.u]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
});
