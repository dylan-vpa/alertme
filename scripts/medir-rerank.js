// Mide si el reranker mejora la búsqueda de la base de conocimiento: top-1 con solo GTE y con GTE + rerank.
//   node scripts/medir-rerank.js
// Usa solo modelos YA descargados (GTE-Large; el reranker si está en disco). No descarga nada.
// Busca entre los fragmentos de la base de conocimiento (data/kb), igual que el chat, y cuenta un acierto
// cuando el primer fragmento pertenece al documento esperado.
import { loadModel, embed, embedBatch, rerank, close, GTE_LARGE_FP16 } from '@qvac/sdk';
import { cargarTodo } from '../server/datos/index.js';
import { fragmentosKb } from '../server/kb/index.js';
import { CATALOGO, enCache } from '../server/ia/catalogo.js';

const K = Number(process.env.IA_RERANK_K) || 12;
const PREGUNTAS = [
  ['¿Cuándo un riesgo se considera no mitigable y hay que reasentar a la familia?', 'decreto-1807-2014'],
  ['¿Qué medidas no estructurales se pueden tomar ante una alerta?', 'decreto-1807-2014'],
  ['¿Cuál es el ancho de la ronda hídrica de un cauce?', 'decreto-2811-1974-art-83'],
  ['¿Qué profundidad y velocidad del agua definen amenaza alta por inundación?', 'ideam-2017-inundacion'],
  ['¿Quiénes integran el Sistema Nacional de Gestión del Riesgo de Desastres?', 'ley-1523-2012'],
  ['¿Qué principios rigen la gestión del riesgo en Colombia?', 'ley-1523-2012'],
  ['¿Se puede compartir el teléfono de un hogar con la ciudadanía?', 'ley-1581-2012'],
  ['¿Cómo se protege la autorización para tratar datos personales?', 'ley-1581-2012'],
  ['¿Cómo calcula la app el puntaje de riesgo de un inmueble?', 'modelo-de-riesgo'],
  ['¿Cómo se cruza la amenaza con la vulnerabilidad en la matriz del POMCA?', 'protocolo-minambiente-2014'],
  ['¿Qué fragilidad tiene una vivienda de bahareque frente a un deslizamiento?', 'sgc-2016-movimientos-en-masa'],
  ['¿Cómo influye el número de pisos y el estado de conservación en la vulnerabilidad?', 'sgc-2016-movimientos-en-masa'],
  ['¿Qué poblaciones son prioritarias en el plan municipal de gestión del riesgo?', 'ungrd-2025-guia-pmgrd'],
];

const norma = (v) => { let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1; return Array.from(v, (x) => x / s); };
const coseno = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

const datos = await cargarTodo();
const frags = (await fragmentosKb(datos)).filter((d) => d.kb_id);
console.log(`Fragmentos de la base de conocimiento: ${frags.length} (de ${new Set(frags.map((d) => d.kb_id)).size} documentos); ${PREGUNTAS.length} preguntas; k=${K}`);

const t0 = Date.now();
const emb = await loadModel({ modelSrc: GTE_LARGE_FP16, modelType: 'embeddings', modelConfig: { gpuLayers: 0, device: 'cpu' } });
const vecs = [];
for (let i = 0; i < frags.length; i += 8) {
  const { embedding } = await embedBatch({ modelId: emb, inputs: frags.slice(i, i + 8).map((d) => d.texto.slice(0, 700)) });
  vecs.push(...embedding.map(norma));
}
console.log(`GTE: ${frags.length} fragmentos embebidos en ${Date.now() - t0} ms`);

const hayRerank = enCache(CATALOGO.rerank_bge_m3.archivos);
const rr = hayRerank ? await loadModel({ modelSrc: CATALOGO.rerank_bge_m3.archivos[0].src, modelType: 'llamacpp-rerank', modelConfig: { device: 'cpu', gpuLayers: 0 } }) : null;

let okGte = 0, okRr = 0, enK = 0, msRr = 0;
for (const [q, esperado] of PREGUNTAS) {
  const { embedding } = await embed({ modelId: emb, input: q });
  const qv = norma(embedding);
  const top = frags.map((d, i) => ({ d, s: coseno(qv, vecs[i]) })).sort((a, b) => b.s - a.s).slice(0, K);
  const g = top[0].d.kb_id === esperado;
  okGte += g;
  enK += top.some((x) => x.d.kb_id === esperado);
  let r1 = null;
  if (rr) {
    const t = Date.now();
    const scores = await rerank({ modelId: rr, query: q, documents: top.map((x) => x.d.texto.slice(0, 1200)) });
    msRr += Date.now() - t;
    r1 = top.map((x, i) => ({ ...x, r: scores[i] })).sort((a, b) => b.r - a.r)[0].d.kb_id;
    okRr += r1 === esperado;
  }
  console.log(`${g ? '✔' : '✖'} GTE ${top[0].d.kb_id.padEnd(30)}${rr ? ` ${r1 === esperado ? '✔' : '✖'} rerank ${r1.padEnd(30)}` : ''} ← ${q}`);
}
const pct = (x) => `${x}/${PREGUNTAS.length} (${Math.round((100 * x) / PREGUNTAS.length)} %)`;
console.log(`\nTop-1 solo GTE:      ${pct(okGte)}`);
console.log(`Esperado en top-${K}:  ${pct(enK)} (techo para el reranker)`);
console.log(rr ? `Top-1 GTE + rerank:  ${pct(okRr)} · ${Math.round(msRr / PREGUNTAS.length)} ms por pregunta` : `Top-1 GTE + rerank:  no medido — ${CATALOGO.rerank_bge_m3.nombre} no está descargado`);
await close();
process.exit(0);
