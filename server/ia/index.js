// Punto de entrada de la IA local (QVAC). El servidor llama a iniciarIA() sin esperar.
import { construirCorpus } from './corpus.js';
import * as qvac from './qvac.js';
import * as tareas from './tareas.js';
import { responder, ejecutar, transmitir } from './respuestas.js';
import { actualizarRecursos } from './recursos.js';
import { proveedor, estadoFabric } from './fabric.js';

export { tareas, responder, transmitir };

export function estadoIA() {
  const e = qvac.estado;
  return {
    llm: e.llm, embeddings: e.embeddings, error: e.error,
    indice: { documentos: e.documentos, indexados: e.indexados, pct: e.documentos ? Math.round((100 * e.indexados) / e.documentos) : 0 },
    ms_carga: e.ms_carga, llm_id: e.llm_id, cancelaciones: e.cancelaciones, reintentos: e.reintentos,
    // Dónde se genera el texto (sin URL ni token): fabric con el local de respaldo, o solo local.
    proveedor: proveedor(), fabric_listo: proveedor() === 'fabric' && estadoFabric().listo,
  };
}
// `llm` es un getter: cambia si recursos.js elige Qwen3 4B al arrancar.
export const MODELOS = { get llm() { return qvac.MODELOS.llm; }, embeddings: qvac.MODELOS.embeddings, get motor() { return proveedor() === 'fabric' ? 'QVAC Fabric del evento + QVAC SDK 0.26 (Tether) en este equipo' : 'QVAC SDK 0.26 (Tether), 100 % local'; } };

export async function iniciarIA(datos) {
  // Con IA=off igual se arma el corpus: el chat busca por palabras (incluida la base de conocimiento).
  const corpus = await construirCorpus(datos);
  qvac.establecerDocs(corpus);
  console.log(`[ia] corpus: ${corpus.length} documentos (${corpus.filter((d) => d.publico).length} públicos)`);
  if (process.env.IA === 'off') { qvac.estado.llm = qvac.estado.embeddings = 'apagado'; return; }
  await qvac.iniciar(corpus);
  actualizarRecursos().catch(() => {}); // RAM y CPU para la card de Configuración (no bloquea)
  console.log('[ia] QVAC listo', JSON.stringify(qvac.estado.ms_carga));
  await precalentar(datos);
}

// IA_PRECALENTAR=n genera de antemano las explicaciones de los n inmuebles y zonas más urgentes.
async function precalentar(datos) {
  const n = Number(process.env.IA_PRECALENTAR || 0);
  if (!n || !qvac.llmListo()) return;
  for (const z of datos.plan.slice(0, n)) await ejecutar(tareas.planZona(datos, z));
  for (const x of datos.inmuebles.slice(0, n)) { await ejecutar(tareas.explicar(datos, x)); await ejecutar(tareas.fichaFamilia(datos, x)); }
  console.log(`[ia] precalentadas ${n} zonas y ${n} inmuebles`);
}
