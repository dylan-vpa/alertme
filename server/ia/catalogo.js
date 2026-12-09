// Catálogo de los modelos QVAC que usa (o puede usar) la app, con su tamaño de descarga y su estado.
//
// Regla: NINGÚN modelo nuevo se descarga solo. loadModel() de QVAC descarga lo que falte, así que antes de cargar
// se comprueba que el archivo ya esté en la caché local (~/.qvac/models). Si no está, la función responde
// «no disponible» con el motivo, salvo que IA_PERMITIR_DESCARGA=1 (o se corra scripts/modelos-qvac.js --descargar).
//
// Cada modelo se carga perezosamente: la primera vez que se usa, nunca al arrancar.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  WHISPER_SPANISH_TINY_Q8_0, WHISPER_SMALL_Q8_0, TTS_MULTILINGUAL_SUPERTONIC2_Q8_0,
  TTS_T3_MULTILINGUAL_CHATTERBOX_Q4_0, TTS_S3GEN_MULTILINGUAL_CHATTERBOX_Q4_0,
  OCR_DOCTR_RECOGNIZER, OCR_DOCTR_DETECTOR, OCR_LATIN, OCR_CRAFT,
  QWEN3_4B_INST_Q4_K_M, QWEN3_1_7B_INST_Q4, GTE_LARGE_FP16,
  VISIONPSY_NANO_460M_MULTIMODAL_FLASH_Q4_K_M, MMPROJ_VISIONPSY_NANO_460M_MULTIMODAL_FLASH_Q8_0,
} from '@qvac/sdk';
import { NoDisponible } from './errores.js';

// Reranker multilingüe (no está en el registro de QVAC): GGUF de Hugging Face fijado a un commit.
// La URL de Hugging Face es solo DESCARGA DE PESOS (un archivo .gguf, una vez, con IA_PERMITIR_DESCARGA): la inferencia
// corre en este equipo con @qvac/sdk. No es la API de inferencia de Hugging Face, que test/sin-nube prohíbe.
// Tamaño medido con HEAD (X-Linked-Size) el 2026-12-09; no se descargó.
export const RERANK_BGE_M3 = {
  src: 'https://huggingface.co/gpustack/bge-reranker-v2-m3-GGUF/resolve/3093af03b1a635e67b084b1d8c03c5f5e020fd05/bge-reranker-v2-m3-Q4_K_M.gguf',
  expectedSize: 438376864,
  name: 'BGE_RERANKER_V2_M3_Q4_K_M',
};

/** Carpeta de modelos de QVAC (la misma que usa el SDK por defecto). */
export const DIR_MODELOS = () => process.env.QVAC_MODELOS_DIR || path.join(os.homedir(), '.qvac', 'models');

const sha16 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex').slice(0, 16);
const base = (p) => p.split(/[?#]/)[0].split('/').pop();

/**
 * Nombre del archivo en la caché, como lo arma el SDK 0.26:
 *   registro → sha256(registryPath)[0:16] + "_" + nombre ;  http(s) → sha256(url)[0:16] + "_" + nombre.
 * Verificado contra los modelos ya descargados (Qwen3 1.7B, Qwen3 0.6B y GTE-Large).
 */
export function archivoEnCache(m) {
  const src = typeof m === 'string' ? m : m.src;
  if (src.startsWith('registry://')) {
    const rp = src.replace(/^registry:\/\/[^/]+\//, '');
    return `${sha16(rp)}_${base(rp)}`;
  }
  if (/^https?:\/\//.test(src)) return `${sha16(src)}_${base(src)}`;
  return null;
}

/** ¿Están todos los archivos del modelo en la caché y completos? Una ruta local cuenta si existe. */
export function enCache(archivos) {
  return archivos.every((a) => {
    const src = typeof a === 'string' ? a : a.src;
    if (!/^(registry|https?):\/\//.test(src)) return fs.existsSync(src);
    try {
      const st = fs.statSync(path.join(DIR_MODELOS(), archivoEnCache(a)));
      return st.isFile() && (!a.expectedSize || st.size === a.expectedSize);
    } catch { return false; }
  });
}

const MB = (b) => Math.round(b / 1e6);

/**
 * id → definición. `archivos` son los descriptores del SDK (con expectedSize del registro) o una URL fijada.
 * `funcion` agrupa los modelos alternativos (se usa el elegido por variables de entorno).
 */
const ENTRADAS = [
  { id: 'qwen3_1_7b', funcion: 'llm', nombre: 'Qwen3 1.7B Instruct Q4', archivos: [QWEN3_1_7B_INST_Q4], licencia: 'Apache 2.0 (Qwen)', fuente: 'Registro QVAC · Hugging Face (unsloth)', existente: true },
  { id: 'qwen3_4b', funcion: 'llm', nombre: 'Qwen3 4B Instruct Q4_K_M', archivos: [QWEN3_4B_INST_Q4_K_M], licencia: 'Apache 2.0 (Qwen)', fuente: 'Registro QVAC (S3)', experimental: true },
  { id: 'gte_large', funcion: 'embeddings', nombre: 'GTE-Large FP16', archivos: [GTE_LARGE_FP16], licencia: 'MIT (thenlper/gte-large)', fuente: 'Registro QVAC · Hugging Face', existente: true },
  { id: 'whisper_es_tiny', funcion: 'voz_a_texto', nombre: 'Whisper tiny español Q8_0', archivos: [WHISPER_SPANISH_TINY_Q8_0], licencia: 'Whisper base de OpenAI: MIT. Origen exacto del ajuste al español no confirmado (los ajustes públicos a español encontrados son Apache 2.0)', fuente: 'Registro QVAC (S3)' },
  { id: 'whisper_small', funcion: 'voz_a_texto', nombre: 'Whisper small Q8_0 (multilingüe)', archivos: [WHISPER_SMALL_Q8_0], licencia: 'MIT (OpenAI Whisper, ggerganov/whisper.cpp)', fuente: 'Registro QVAC · Hugging Face', experimental: true },
  { id: 'supertonic2', funcion: 'texto_a_voz', nombre: 'Supertonic 2 multilingüe Q8_0', archivos: [TTS_MULTILINGUAL_SUPERTONIC2_Q8_0], licencia: 'Pesos: BigScience OpenRAIL-M (uso comercial permitido con restricciones de uso, p. ej. aclarar que la voz es sintética); código: MIT. huggingface.co/Supertone/supertonic-2', fuente: 'Registro QVAC (S3)', experimental: true },
  { id: 'chatterbox_ml', funcion: 'texto_a_voz', nombre: 'Chatterbox multilingüe Q4_0 (T3 + S3Gen)', archivos: [TTS_T3_MULTILINGUAL_CHATTERBOX_Q4_0, TTS_S3GEN_MULTILINGUAL_CHATTERBOX_Q4_0], licencia: 'MIT (Resemble AI)', fuente: 'Registro QVAC (S3)', experimental: true },
  { id: 'rerank_bge_m3', funcion: 'rerank', nombre: 'BGE reranker v2 m3 Q4_K_M', archivos: [RERANK_BGE_M3], licencia: 'Apache 2.0 (BAAI)', fuente: 'Hugging Face (gpustack/bge-reranker-v2-m3-GGUF)', experimental: true },
  { id: 'ocr_doctr', funcion: 'ocr', nombre: 'OCR docTR (DBNet + CRNN MobileNet)', archivos: [OCR_DOCTR_RECOGNIZER, OCR_DOCTR_DETECTOR], licencia: 'Apache 2.0 (Mindee docTR)', fuente: 'Registro QVAC (S3)', experimental: true },
  { id: 'ocr_easyocr', funcion: 'ocr', nombre: 'OCR EasyOCR latino (CRAFT + latin_g2)', archivos: [OCR_LATIN, OCR_CRAFT], licencia: 'Apache 2.0 (JaidedAI EasyOCR)', fuente: 'Registro QVAC (S3)', experimental: true },
  { id: 'visionpsy_nano', funcion: 'vision', nombre: 'VisionPsy Nano Flash 460M Q4_K_M + mmproj Q8_0', archivos: [VISIONPSY_NANO_460M_MULTIMODAL_FLASH_Q4_K_M, MMPROJ_VISIONPSY_NANO_460M_MULTIMODAL_FLASH_Q8_0], licencia: 'Apache 2.0 (Tether Data)', fuente: 'Registro QVAC', experimental: true },
];

export const CATALOGO = Object.fromEntries(ENTRADAS.map((e) => [e.id, { ...e, bytes: e.archivos.reduce((s, a) => s + (a.expectedSize || 0), 0) }]));

/** Modelo elegido para cada función nueva (con override por variable de entorno). */
export function elegido(funcion) {
  const v = (n, def, permitidos) => { const x = String(process.env[n] || '').trim().toLowerCase(); return permitidos[x] || def; };
  switch (funcion) {
    case 'voz_a_texto': return v('IA_STT_MODELO', 'whisper_es_tiny', { tiny: 'whisper_es_tiny', whisper_es_tiny: 'whisper_es_tiny', small: 'whisper_small', whisper_small: 'whisper_small' });
    case 'texto_a_voz': return v('IA_TTS_MODELO', 'supertonic2', { supertonic: 'supertonic2', supertonic2: 'supertonic2', chatterbox: 'chatterbox_ml', chatterbox_ml: 'chatterbox_ml' });
    case 'ocr': return v('IA_OCR_MODELO', 'ocr_doctr', { doctr: 'ocr_doctr', ocr_doctr: 'ocr_doctr', easyocr: 'ocr_easyocr', ocr_easyocr: 'ocr_easyocr' });
    case 'rerank': return 'rerank_bge_m3';
    default: return null;
  }
}

// ---------------- estado en memoria de cada modelo ----------------
// no_descargado → no_cargado → cargando → listo | error ;  apagado con IA=off.
const vivos = new Map(); // id → { estado, modelId, promesa, error, ms_carga, usos }
const fila = (id) => { if (!vivos.has(id)) vivos.set(id, { estado: null, modelId: null, promesa: null, error: null, ms_carga: null, usos: 0 }); return vivos.get(id); };

export const iaApagada = () => process.env.IA === 'off';
export const descargaPermitida = () => process.env.IA_PERMITIR_DESCARGA === '1';

/** Estado público de un modelo (para la card de Configuración y /api/voz/estado). Sin rutas ni secretos. */
export function estadoModelo(id) {
  const m = CATALOGO[id];
  const v = fila(id);
  const disco = enCache(m.archivos);
  let estado = v.estado;
  if (!estado || estado === 'no_cargado' || estado === 'no_descargado') estado = iaApagada() ? 'apagado' : disco ? 'no_cargado' : 'no_descargado';
  return {
    id, nombre: m.nombre, funcion: m.funcion, estado, experimental: Boolean(m.experimental),
    en_disco: disco, tamano_mb: MB(m.bytes), licencia: m.licencia, fuente: m.fuente,
    ms_carga: v.ms_carga, error: v.error,
  };
}

/** ¿Se puede usar ya (o cargar sin descargar)? { disponible, motivo } */
export function disponibilidad(id) {
  const m = CATALOGO[id];
  if (iaApagada()) return { disponible: false, motivo: 'La IA local está apagada en este servidor (IA=off).' };
  const v = fila(id);
  if (v.estado === 'error' && !enCache(m.archivos)) return { disponible: false, motivo: v.error };
  if (!enCache(m.archivos) && (m.funcion === 'vision' || !descargaPermitida()))
    return { disponible: false, motivo: `El modelo ${m.nombre} (${MB(m.bytes)} MB) no está descargado en este equipo. La descarga está pendiente de aprobación.` };
  return { disponible: true, motivo: null };
}

/**
 * Devuelve el modelId cargado; lo carga la primera vez (una sola carga aunque lleguen varias peticiones).
 * `cargar()` recibe nada y devuelve el modelId (usa loadModel del SDK).
 */
export async function asegurar(id, cargar) {
  const d = disponibilidad(id);
  if (!d.disponible) throw new NoDisponible(d.motivo, { modelo: id });
  const v = fila(id);
  if (v.modelId) return v.modelId;
  if (!v.promesa) {
    const t0 = Date.now();
    v.estado = 'cargando'; v.error = null;
    console.log(`[ia] cargando ${CATALOGO[id].nombre} (primera vez que se usa)…`);
    v.promesa = cargar().then((modelId) => {
      v.modelId = modelId; v.estado = 'listo'; v.ms_carga = Date.now() - t0;
      console.log(`[ia] ${CATALOGO[id].nombre} listo en ${v.ms_carga} ms`);
      return modelId;
    }, (e) => {
      v.estado = 'error'; v.error = String(e?.message || e).slice(0, 300); v.promesa = null;
      console.error(`[ia] no se pudo cargar ${CATALOGO[id].nombre}`, e);
      throw e;
    });
  }
  return v.promesa;
}

/** Olvida el modelId (tras una caída del worker): la próxima llamada lo vuelve a cargar. */
export function olvidar(id) { const v = fila(id); v.modelId = null; v.promesa = null; if (v.estado === 'listo') v.estado = 'no_cargado'; }
export const usar = (id) => { fila(id).usos++; };

/** Solo para pruebas. */
export function _reiniciar() { vivos.clear(); }
