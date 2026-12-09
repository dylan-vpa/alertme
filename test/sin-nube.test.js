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
