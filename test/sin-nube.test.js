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

test('visión: sin los archivos locales no descarga modelos ni usa Fabric aunque estén habilitados', async (t) => {
  const { analizarFoto } = await import('../server/ia/vision.js');
  const variables = { IA: 'on', IA_VISION_MODELO: 'visionpsy_nano', IA_PERMITIR_DESCARGA: '1', QVAC_PROVEEDOR: 'fabric',
    QVAC_MODELOS_DIR: fs.mkdtempSync(path.join(process.env.TEMP || process.env.TMP || '/tmp', 'vision-sin-nube-')) };
  const originales = Object.fromEntries(Object.keys(variables).map((k) => [k, process.env[k]]));
  Object.assign(process.env, variables);
  t.after(() => {
    fs.rmdirSync(variables.QVAC_MODELOS_DIR);
    for (const [k, v] of Object.entries(originales)) v === undefined ? delete process.env[k] : process.env[k] = v;
  });
  const peticion = t.mock.method(globalThis, 'fetch', () => { throw new Error('La visión no debe usar HTTP'); });
  assert.deepEqual(await analizarFoto(Buffer.from('foto simulada'), { tipo: 'reporte' }), { estado: 'sin_modelo' });
  assert.equal(peticion.mock.callCount(), 0);
});
