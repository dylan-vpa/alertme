// IA local con QVAC (Tether): modelo de lenguaje Qwen3 1.7B y embeddings GTE-Large, ambos en CPU.
// Nada sale del equipo: los modelos viven en ~/.qvac/models y los datos en disco.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadModel, completion, embed, embedBatch, QWEN3_1_7B_INST_Q4, GTE_LARGE_FP16 } from '@qvac/sdk';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DERIVADOS = path.join(ROOT, 'data/derivados');
const CACHE_EMB = path.join(DERIVADOS, 'embeddings_cache.json');

// En este equipo la GPU integrada (Radeon 780M, Vulkan) hace caer el worker: se fuerza la CPU.
const CPU = { gpuLayers: 0, device: 'cpu' };
const MAX_EMB = 700; // GTE-Large acepta 512 tokens como máximo (~700 caracteres en español)

export const MODELOS = {
  llm: 'Qwen3 1.7B Instruct Q4 (QVAC, CPU)',
  embeddings: 'GTE-Large FP16 (QVAC, CPU)',
};

export const estado = {
  llm: 'pendiente', embeddings: 'pendiente', error: null,
  documentos: 0, indexados: 0, ms_carga: { llm: null, embeddings: null, indice: null },
};

let llmId, embId;
let docs = [];
let vecs = [];

const norma = (v) => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Float32Array.from(v, (x) => x / s); };
const coseno = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const hash = (t) => crypto.createHash('sha1').update(t).digest('hex').slice(0, 16);

// QVAC acepta una sola petición a la vez por modelo: una cola para embeddings y otra para el LLM.
function crearCola() {
  let cola = Promise.resolve();
  return (fn) => { const r = cola.then(fn, fn); cola = r.catch(() => {}); return r; };
}
const colaEmb = crearCola();
const colaLlm = crearCola();

/** Carga los modelos e indexa el corpus. No bloquea al servidor: se llama sin await. */
export async function iniciar(corpus) {
  docs = corpus;
  vecs = new Array(docs.length);
  estado.documentos = docs.length;
  try {
    let t0 = Date.now();
    estado.embeddings = 'cargando';
    embId = await loadModel({ modelSrc: GTE_LARGE_FP16, modelType: 'embeddings', modelConfig: CPU });
    estado.embeddings = 'indexando';
    estado.ms_carga.embeddings = Date.now() - t0;

    // El LLM carga en paralelo con la indexación: la demo puede explicar antes de terminar el índice.
    t0 = Date.now();
    estado.llm = 'cargando';
    const cargaLlm = loadModel({ modelSrc: QWEN3_1_7B_INST_Q4, modelConfig: { ...CPU, ctxSize: 8192 } })
      .then((id) => { llmId = id; estado.llm = 'listo'; estado.ms_carga.llm = Date.now() - t0; })
      .catch((e) => { estado.llm = 'error'; estado.error = 'LLM: ' + e.message; console.error('[ia] LLM', e); });

    await indexar();
    await cargaLlm;
  } catch (e) {
    estado.error = e.message;
    if (estado.embeddings !== 'listo') estado.embeddings = 'error';
    console.error('[ia] error al iniciar QVAC', e);
  }
}

async function indexar() {
  const t0 = Date.now();
  await fs.mkdir(DERIVADOS, { recursive: true });
  let cache = {};
  try { cache = JSON.parse(await fs.readFile(CACHE_EMB, 'utf8')); } catch {}
  const clave = (d) => hash('gte-large|' + d.texto.slice(0, MAX_EMB));
  docs.forEach((d, i) => { const v = cache[clave(d)]; if (v) vecs[i] = norma(v); });
  // Primero lo agregado (lo que ve el público), luego la norma y al final lo privado.
  const PRIO = { indicadores: 0, modelo: 0, zona: 1, barrio: 2, eventos: 3, lluvia: 3, costos: 3, norma: 4, inmueble: 5 };
  const faltan = docs.map((d, i) => ({ i, k: clave(d) })).filter(({ k }) => !cache[k])
    .sort((a, b) => (PRIO[docs[a.i].tipo] ?? 9) - (PRIO[docs[b.i].tipo] ?? 9));
  estado.indexados = docs.length - faltan.length;
  const LOTE = 8;
  for (let j = 0; j < faltan.length; j += LOTE) {
    const lote = faltan.slice(j, j + LOTE);
    const { embedding } = await colaEmb(() => embedBatch({ modelId: embId, inputs: lote.map(({ i }) => docs[i].texto.slice(0, MAX_EMB)) }));
    lote.forEach(({ i, k }, n) => { cache[k] = Array.from(embedding[n], (x) => +x.toFixed(5)); vecs[i] = norma(cache[k]); });
    estado.indexados += lote.length;
    if ((j / LOTE) % 5 === 4) await fs.writeFile(CACHE_EMB, JSON.stringify(cache));
  }
  if (faltan.length) await fs.writeFile(CACHE_EMB, JSON.stringify(cache));
  estado.embeddings = 'listo';
  estado.ms_carga.indice = Date.now() - t0;
}

/** Búsqueda semántica. Solo considera documentos ya indexados y que cumplan el filtro. */
export async function buscar(consulta, k = 4, filtro = () => true) {
  if (!embId) return [];
  const { embedding } = await colaEmb(() => embed({ modelId: embId, input: consulta.slice(0, MAX_EMB) }));
  const q = norma(embedding);
  return docs.map((d, i) => ({ d, s: vecs[i] ? coseno(q, vecs[i]) : -2 }))
    .filter(({ d, s }) => s > -2 && filtro(d)).sort((a, b) => b.s - a.s).slice(0, k)
    .map(({ d, s }) => ({ ...d, score: +s.toFixed(3) }));
}

export const docsDe = (pred) => docs.filter(pred);
export const llmListo = () => estado.llm === 'listo';

// Quita los bloques <think>…</think> de Qwen3; corta en un <think> sin cerrar o en una etiqueta a medias.
function limpiar(crudo, final = false) {
  let v = crudo.replace(/<think>[\s\S]*?<\/think>/g, '');
  const abierto = v.indexOf('<think>');
  if (abierto >= 0) v = v.slice(0, abierto);
  if (!final) v = v.replace(/<\/?[a-z]{0,6}$/i, '');
  return v.replace(/^\s+/, '');
}

/**
 * Genera texto con Qwen3 en streaming. Usa /no_think y filtra cualquier bloque <think>.
 * onToken recibe cada fragmento visible. Devuelve el texto completo.
 */
export function generar({ sistema, usuario, onToken = () => {}, predict = 320 }) {
  return colaLlm(async () => {
    const history = [
      { role: 'system', content: sistema },
      { role: 'user', content: `${usuario} /no_think` },
    ];
    const r = completion({ modelId: llmId, history, stream: true, generationParams: { temperature: 0.2, predict } });
    let crudo = '', emitido = 0, visible = '';
    for await (const t of r.tokenStream) {
      crudo += t;
      visible = limpiar(crudo);
      if (visible.length > emitido) { onToken(visible.slice(emitido)); emitido = visible.length; }
    }
    visible = limpiar(crudo, true).trimEnd();
    if (visible.length > emitido) onToken(visible.slice(emitido));
    return visible;
  });
}
