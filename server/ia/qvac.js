// IA local con QVAC (Tether): modelo de lenguaje Qwen3 1.7B y embeddings GTE-Large, ambos en CPU.
// Nada sale del equipo: los modelos viven en ~/.qvac/models y los datos en disco.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadModel, completion, embed, embedBatch, cancel, GTE_LARGE_FP16 } from '@qvac/sdk';
import { CATALOGO } from './catalogo.js';
import { elegirLLM, eleccion } from './recursos.js';
import { Cancelado, conReintento, esCancelacion } from './errores.js';
import { proveedor, estadoFabric, generarFabric } from './fabric.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DERIVADOS = process.env.IA_CACHE_DIR || path.join(ROOT, 'data/derivados');
const CACHE_EMB = path.join(DERIVADOS, 'embeddings_cache.json');

// En este equipo la GPU integrada (Radeon 780M, Vulkan) hace caer el worker: se fuerza la CPU.
const CPU = { gpuLayers: 0, device: 'cpu' };
const MAX_EMB = 700; // GTE-Large acepta 512 tokens como máximo (~700 caracteres en español)

export const MODELOS = {
  llm: 'Qwen3 1.7B Instruct Q4 (QVAC, CPU)', // cambia si recursos.js elige Qwen3 4B
  embeddings: 'GTE-Large FP16 (QVAC, CPU)',
};
const CTX = 8192;

export const estado = {
  llm: 'pendiente', embeddings: 'pendiente', error: null, llm_id: 'qwen3_1_7b', cancelaciones: 0, reintentos: 0,
  documentos: 0, indexados: 0, ms_carga: { llm: null, embeddings: null, indice: null },
};

let llmId, embId;
let docs = [];
let vecs = new WeakMap(); // documento → vector normalizado (sobrevive a reemplazos parciales del corpus)
let cache = null;         // hash del texto → embedding (data/derivados/embeddings_cache.json)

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
  establecerDocs(corpus);
  try {
    const t0 = Date.now();
    estado.embeddings = 'cargando';
    embId = await loadModel({ modelSrc: GTE_LARGE_FP16, modelType: 'embeddings', modelConfig: CPU });
    estado.embeddings = 'indexando';
    estado.ms_carga.embeddings = Date.now() - t0;

    // El LLM carga en paralelo con la indexación: la demo puede explicar antes de terminar el índice.
    // Qwen3 1.7B por defecto; 4B solo si ya está descargado y QVAC dice que cabe (ver recursos.js).
    const cargaLlm = cargarLlm()
      .catch((e) => { estado.llm = 'error'; estado.error = 'LLM: ' + e.message; console.error('[ia] LLM', e); });

    await indexar();
    await cargaLlm;
  } catch (e) {
    estado.error = e.message;
    if (estado.embeddings !== 'listo') estado.embeddings = 'error';
    console.error('[ia] error al iniciar QVAC', e);
  }
}

/** Elige y carga el LLM (también sirve para recargarlo tras una caída del worker). */
async function cargarLlm() {
  const t0 = Date.now();
  // Con QVAC Fabric elegido, el modelo local se carga igual: responde lo que no puede salir del equipo (inmuebles,
  // hogares) y toma el relevo si Fabric falla. IA_RESPALDO_LOCAL=off lo omite (equipos con poca memoria).
  if (proveedor() === 'fabric' && ['off', '0', 'no'].includes(String(process.env.IA_RESPALDO_LOCAL || '').trim().toLowerCase())) {
    const f = estadoFabric();
    estado.llm_id = 'fabric';
    MODELOS.llm = 'QVAC Fabric del evento (servidor de los organizadores)';
    estado.llm = f.listo ? 'listo' : 'error';
    if (!f.listo) estado.error = 'QVAC_PROVEEDOR=fabric sin QVAC_FABRIC_URL';
    return null;
  }
  estado.llm = 'cargando';
  const id = await elegirLLM({ ctxSize: CTX });
  estado.llm_id = id;
  MODELOS.llm = `${CATALOGO[id].nombre} (QVAC, CPU)`;
  if (id !== 'qwen3_1_7b') console.log(`[ia] LLM elegido: ${CATALOGO[id].nombre} (${eleccion.motivo})`);
  llmId = await loadModel({ modelSrc: CATALOGO[id].archivos[0], modelConfig: { ...CPU, ctxSize: CTX } });
  estado.llm = 'listo';
  estado.ms_carga.llm = Date.now() - t0;
  return llmId;
}

/** Fija el corpus sin cargar modelos (IA=off): la búsqueda por palabras ya puede usarlo. */
export function establecerDocs(corpus) {
  docs = corpus;
  estado.documentos = docs.length;
  estado.indexados = docs.filter((d) => vecs.has(d)).length;
}

const clave = (d) => hash('gte-large|' + d.texto.slice(0, MAX_EMB));
async function leerCache() {
  if (!cache) { try { cache = JSON.parse(await fs.readFile(CACHE_EMB, 'utf8')); } catch { cache = {}; } }
  return cache;
}

// Primero lo agregado (lo que ve el público), luego la base de conocimiento y la norma, y al final lo privado.
const PRIO = { indicadores: 0, modelo: 0, zona: 1, barrio: 2, eventos: 3, lluvia: 3, costos: 3, kb: 4, norma: 4, inmueble: 5 };

/**
 * Embeddings incrementales por hash del texto: solo se calcula lo que no está en la caché.
 * Devuelve { nuevos, reusados }.
 */
async function embeber(lista, alAvanzar = () => {}) {
  await fs.mkdir(DERIVADOS, { recursive: true });
  const c = await leerCache();
  let reusados = 0;
  for (const d of lista) { const v = c[clave(d)]; if (v) { vecs.set(d, norma(v)); reusados++; } }
  const faltan = lista.filter((d) => !vecs.has(d)).sort((a, b) => (PRIO[a.tipo] ?? 9) - (PRIO[b.tipo] ?? 9));
  const LOTE = 8;
  for (let j = 0; j < faltan.length; j += LOTE) {
    const lote = faltan.slice(j, j + LOTE);
    const { embedding } = await colaEmb(() => embedBatch({ modelId: embId, inputs: lote.map((d) => d.texto.slice(0, MAX_EMB)) }));
    lote.forEach((d, n) => { const k = clave(d); c[k] = Array.from(embedding[n], (x) => +x.toFixed(5)); vecs.set(d, norma(c[k])); });
    alAvanzar(lote.length);
    if ((j / LOTE) % 5 === 4) await fs.writeFile(CACHE_EMB, JSON.stringify(c));
  }
  if (faltan.length) await fs.writeFile(CACHE_EMB, JSON.stringify(c));
  return { nuevos: faltan.length, reusados };
}

async function indexar() {
  const t0 = Date.now();
  estado.indexados = 0;
  const r = await embeber(docs, (n) => { estado.indexados += n; });
  estado.indexados = docs.filter((d) => vecs.has(d)).length;
  estado.embeddings = 'listo';
  estado.ms_carga.indice = Date.now() - t0;
  return r;
}

/**
 * Reemplaza en el corpus todos los documentos cuyo id empieza por `prefijo` (p. ej. 'kb:') por `nuevos`
 * y calcula solo los embeddings que faltan. Si los embeddings aún no cargan, el índice inicial los tomará.
 */
export async function actualizarGrupo(prefijo, nuevos) {
  docs = docs.filter((d) => !d.id.startsWith(prefijo)).concat(nuevos);
  estado.documentos = docs.length;
  if (!embId || estado.embeddings !== 'listo') {
    estado.indexados = docs.filter((d) => vecs.has(d)).length;
    return { nuevos: 0, reusados: 0, pendiente: true };
  }
  const r = await embeber(nuevos);
  estado.indexados = docs.filter((d) => vecs.has(d)).length;
  return { ...r, pendiente: false };
}

export const indexado = (d) => vecs.has(d);

/** Búsqueda semántica. Solo considera documentos ya indexados y que cumplan el filtro. */
export async function buscar(consulta, k = 4, filtro = () => true) {
  if (!embId) return [];
  const { embedding } = await colaEmb(() => embed({ modelId: embId, input: consulta.slice(0, MAX_EMB) }));
  const q = norma(embedding);
  return docs.map((d) => ({ d, s: vecs.has(d) ? coseno(q, vecs.get(d)) : -2 }))
    .filter(({ d, s }) => s > -2 && filtro(d)).sort((a, b) => b.s - a.s).slice(0, k)
    .map(({ d, s }) => ({ ...d, score: +s.toFixed(3) }));
}

export const docsDe = (pred) => docs.filter(pred);
// Listo si el modelo local cargó, o si Prevención eligió QVAC Fabric y está configurado.
export const llmListo = () => estado.llm === 'listo' || (proveedor() === 'fabric' && estadoFabric().listo);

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
 * `signal` (AbortSignal): si se aborta (botón «Detener» o el cliente cerró la conexión), se cancela la
 * generación en QVAC con cancel({ requestId }) y se lanza Cancelado con el texto parcial.
 * Errores tipados de QVAC: ContextOverflowError → un reintento con la mitad del contexto;
 * WorkerCrashedError / ModelHandleInvalidatedError → se recarga el modelo y se reintenta una vez.
 * Solo se reintenta si todavía no se mostró texto al usuario.
 */
export function generar({ sistema, usuario, onToken = () => {}, predict = 320, signal, remoto = proveedor() === 'fabric', onCorte = () => {} }) {
  let emitido = 0;
  // Tope de tokens con holgura: el de cada tarea es la extensión esperada, no un corte (antes las respuestas
  // largas quedaban a medias). Si aun así se acaba, se entrega hasta la última frase completa.
  const tope = topeTokens(predict);
  // Se muestra frase por frase: lo que va después de la última frase completa espera hasta saber si el modelo
  // la terminó. Así un corte por tope nunca deja una palabra o una cifra a medias en pantalla.
  const mostrar = (v, final, cortado) => {
    const hasta = final && !cortado ? v.length : finDeFrase(v);
    if (hasta > emitido) { onToken(v.slice(emitido, hasta)); emitido = hasta; }
    return final ? (cortado ? v.slice(0, Math.max(emitido, hasta)).trimEnd() : v) : v;
  };
  return colaLlm(() => conReintento(async (intento, info) => {
    if (signal?.aborted) throw new Cancelado('');
    const contenido = info?.reintentar === 'recortar' ? recortarContexto(usuario) : usuario;
    const history = [
      { role: 'system', content: sistema },
      { role: 'user', content: `${contenido} /no_think` },
    ];
    if (remoto) {
      // Servidor QVAC Fabric del evento: abortar el fetch corta la generación allá.
      let crudoF = '', fin = null;
      try {
        await generarFabric({ history, predict: tope, signal, onFin: (f) => { fin = f; }, onDelta: (t) => {
          crudoF += t;
          mostrar(limpiar(crudoF), false);
        } });
      } catch (e) {
        if (signal?.aborted) { estado.cancelaciones++; throw new Cancelado(limpiar(crudoF, true)); }
        throw e;
      }
      const cortadoF = fin === 'length';
      if (cortadoF) { estado.cortes = (estado.cortes ?? 0) + 1; onCorte(); }
      return mostrar(limpiar(crudoF, true).trimEnd(), true, cortadoF);
    }
    const r = completion({ modelId: llmId, history, stream: true, generationParams: { temperature: 0.2, predict: tope } });
    const alAbortar = () => { estado.cancelaciones++; cancel({ requestId: r.requestId }).catch(() => {}); };
    signal?.addEventListener('abort', alAbortar, { once: true });
    let crudo = '', tokens = 0;
    try {
      for await (const t of r.tokenStream) {
        if (signal?.aborted) break;
        crudo += t; tokens++;
        mostrar(limpiar(crudo), false);
      }
    } catch (e) {
      if (signal?.aborted || esCancelacion(e)) throw new Cancelado(limpiar(crudo, true));
      throw e;
    } finally {
      signal?.removeEventListener('abort', alAbortar);
    }
    if (signal?.aborted) throw new Cancelado(limpiar(crudo, true));
    const cortado = tokens >= tope;
    if (cortado) { estado.cortes = (estado.cortes ?? 0) + 1; onCorte(); }
    return mostrar(limpiar(crudo, true).trimEnd(), true, cortado);
  }, {
    puedeReintentar: () => emitido === 0 && !signal?.aborted,
    antes: async (info) => {
      estado.reintentos++;
      if (info.reintentar === 'recargar') { llmId = null; await cargarLlm(); }
    },
  }));
}

/** Tope real de tokens: el doble de lo que pide la tarea y al menos 600. */
export const topeTokens = (predict) => Math.max(600, Math.round((Number(predict) || 320) * 2));

/**
 * Fin de la última frase completa de `v`: tras «.», «!», «?», «…» o «:» seguido de espacio, o tras un salto de línea
 * (viñetas).
 */
export function finDeFrase(v) {
  let i = -1;
  // El punto exige un espacio o salto después: «1.146» o «3,5.» a medias no cuentan como fin de frase.
  for (const m of v.matchAll(/[.!?…:](?=\s)|\n/g)) {
    // «2. » al comienzo de una línea es el número de una lista, no el fin de una frase.
    if (v[m.index] === '.' && /(^|\n)\s*\d+$/.test(v.slice(0, m.index))) continue;
    i = m.index + 1;
  }
  return Math.max(0, i);
}

// Para ContextOverflowError: deja la pregunta y la primera mitad del CONTEXTO.
function recortarContexto(usuario) {
  const i = usuario.indexOf('PREGUNTA:');
  if (i < 0) return usuario.slice(0, Math.floor(usuario.length / 2));
  const ctx = usuario.slice(0, i);
  return ctx.slice(0, Math.floor(ctx.length / 2)) + '\n…\n\n' + usuario.slice(i);
}
