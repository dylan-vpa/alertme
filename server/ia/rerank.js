// Reranking con QVAC (PLUGIN_RERANK, llamacpp-rerank): GTE trae los IA_RERANK_K candidatos más cercanos y un
// cross-encoder multilingüe (BGE reranker v2 m3) los reordena antes de armar el contexto del chat.
//
// Variables (ver .env.example):
//   IA_RERANK=auto|on|off   auto (por defecto): se usa solo si el modelo ya está descargado.
//   IA_RERANK_K=12          candidatos que GTE pasa al reranker.
//   IA_RERANK_UMBRAL=       puntaje mínimo del reranker (crudo, depende del modelo). Vacío = sin umbral.
// Si el reranker no está o falla, se usa el orden de GTE (sin romper la respuesta).
import { loadModel, rerank } from '@qvac/sdk';
import { CATALOGO, asegurar, disponibilidad, olvidar, usar, iaApagada } from './catalogo.js';
import { conReintento, mensajeAmable } from './errores.js';

const ID = 'rerank_bge_m3';
const MAX_DOC = 1200; // caracteres por documento que ve el reranker

export const config = () => ({
  modo: (process.env.IA_RERANK || 'auto').toLowerCase(),
  k: Math.max(2, Math.min(50, Number(process.env.IA_RERANK_K) || 12)),
  umbral: process.env.IA_RERANK_UMBRAL !== undefined && String(process.env.IA_RERANK_UMBRAL).trim() !== '' && Number.isFinite(Number(process.env.IA_RERANK_UMBRAL))
    ? Number(process.env.IA_RERANK_UMBRAL) : null,
});

/** ¿Se debe intentar reordenar? (sin cargar ni descargar nada). */
export function activo() {
  const { modo } = config();
  if (modo === 'off' || iaApagada()) return false;
  return disponibilidad(ID).disponible;
}

export function estadoRerank() {
  const c = config();
  return { ...c, ...disponibilidad(ID), activo: activo(), modelo: CATALOGO[ID].nombre };
}

let cola = Promise.resolve();
const enCola = (fn) => { const r = cola.then(fn, fn); cola = r.catch(() => {}); return r; };

/**
 * Reordena `candidatos` (objetos con .texto) por relevancia a `consulta` y devuelve los `n` mejores.
 * Cada resultado lleva `score_rerank`. Devuelve null si el reranker no está disponible o falla.
 */
export async function reordenar(consulta, candidatos, n = 4, { forzar = false } = {}) {
  if (!candidatos.length) return [];
  if (!forzar && !activo()) return null;
  const { umbral } = config();
  try {
    const scores = await enCola(() => conReintento(async () => {
      const modelId = await asegurar(ID, () => loadModel({ modelSrc: CATALOGO[ID].archivos[0].src, modelType: 'llamacpp-rerank', modelConfig: { device: 'cpu', gpuLayers: 0 } }));
      usar(ID);
      return rerank({ modelId, query: consulta.slice(0, 500), documents: candidatos.map((d) => d.texto.slice(0, MAX_DOC)) });
    }, { antes: async () => olvidar(ID) }));
    return candidatos.map((d, i) => ({ ...d, score_rerank: +Number(scores[i]).toFixed(4) }))
      .filter((d) => umbral === null || d.score_rerank >= umbral)
      .sort((a, b) => b.score_rerank - a.score_rerank)
      .slice(0, n);
  } catch (e) {
    console.warn('[ia] rerank no disponible, sigo con el orden de GTE:', mensajeAmable(e), e?.message || '');
    return null;
  }
}
