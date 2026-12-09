// Voz con QVAC, todo en CPU y en memoria (el audio nunca se escribe en disco):
//   - Voz a texto: Whisper en español (tiny Q8_0 por defecto; IA_STT_MODELO=small para Whisper small).
//   - Texto a voz: Supertonic 2 multilingüe, idioma es (IA_TTS_MODELO=chatterbox para Chatterbox multilingüe).
// Cada modelo se carga la primera vez que se usa y solo si ya está descargado (ver catalogo.js).
import { loadModel, transcribe, textToSpeech } from '@qvac/sdk';
import { CATALOGO, asegurar, disponibilidad, elegido, estadoModelo, olvidar, usar } from './catalogo.js';
import { conReintento } from './errores.js';
import { wavParaWhisper, crearWav } from './audio.js';

const CPU_THREADS = Number(process.env.IA_VOZ_HILOS || 0) || undefined;
const MAX_TEXTO_TTS = 900;

function crearCola() {
  let cola = Promise.resolve();
  return (fn) => { const r = cola.then(fn, fn); cola = r.catch(() => {}); return r; };
}
const colaStt = crearCola();
const colaTts = crearCola();

// ---------------- voz a texto ----------------
function cargarWhisper(id) {
  const m = CATALOGO[id];
  return loadModel({
    modelSrc: m.archivos[0],
    modelConfig: {
      language: 'es', translate: false, audioFormat: 's16le', strategy: 'greedy',
      noTimestamps: true, singleSegment: false, temperature: 0, suppressBlank: true, suppressNst: true,
      ...(CPU_THREADS ? { threads: CPU_THREADS } : {}),
      contextParams: { useGpu: false },
    },
  });
}

/** Estado de la función para la UI (sin rutas ni secretos). */
export function estadoTranscribir() {
  const id = elegido('voz_a_texto');
  return { ...disponibilidad(id), modelo: CATALOGO[id].nombre, id, experimental: estadoModelo(id).experimental, estado: estadoModelo(id).estado };
}
export function estadoHablar() {
  const id = elegido('texto_a_voz');
  return { ...disponibilidad(id), modelo: CATALOGO[id].nombre, id, experimental: true, estado: estadoModelo(id).estado };
}

/**
 * WAV (cualquier tasa, mono o estéreo) → texto. El buffer se procesa en memoria y se descarta.
 * @returns {{ texto: string, segundos: number, ms: number, modelo: string }}
 */
export async function transcribir(wav) {
  const id = elegido('voz_a_texto');
  const { pcm, segundos } = wavParaWhisper(wav);
  const t0 = Date.now();
  const texto = await colaStt(() => conReintento(async () => {
    const modelId = await asegurar(id, () => cargarWhisper(id));
    usar(id);
    return transcribe({ modelId, audioChunk: pcm });
  }, { antes: async () => olvidar(id) }));
  return { texto: limpiarTranscripcion(texto), segundos, ms: Date.now() - t0, modelo: CATALOGO[id].nombre };
}

/** Quita marcas de Whisper ([BLANK_AUDIO], (música)…) y espacios sobrantes. */
export function limpiarTranscripcion(t) {
  return String(t || '').replace(/\[[^\]]*\]/g, ' ').replace(/\((?:m[úu]sica|music|risas|aplausos)[^)]*\)/gi, ' ').replace(/\s+/g, ' ').trim();
}

// ---------------- texto a voz ----------------
function cargarTts(id) {
  if (id === 'chatterbox_ml') {
    const [t3, s3gen] = CATALOGO[id].archivos;
    return loadModel({
      modelSrc: t3,
      modelConfig: { ttsEngine: 'chatterbox', language: 'es', s3genModelSrc: s3gen, cfmSteps: 1, useGpu: false, ...(CPU_THREADS ? { threads: CPU_THREADS } : {}) },
    });
  }
  return loadModel({
    modelSrc: CATALOGO[id].archivos[0],
    modelConfig: { ttsEngine: 'supertonic', language: 'es', voice: process.env.IA_TTS_VOZ || 'F1', ttsSpeed: 1.0, ttsNumInferenceSteps: 5, useGpu: false },
  });
}

/** Texto listo para leer en voz alta: sin Markdown, sin citas [n] y sin URL. */
export function textoParaVoz(t) {
  return String(t || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[(\d+(?:,\s*\d+)*)\]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#>`|]/g, '')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\.(\s*\.)+/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXTO_TTS);
}

/**
 * Texto → WAV PCM 16 bits mono (Buffer en memoria).
 * @returns {{ wav: Buffer, tasa: number, ms: number, modelo: string, segundos: number }}
 */
export async function hablar(texto) {
  const id = elegido('texto_a_voz');
  const limpio = textoParaVoz(texto);
  if (!limpio) { const e = new Error('No hay texto para leer.'); e.status = 400; throw e; }
  const t0 = Date.now();
  const { muestras, tasa } = await colaTts(() => conReintento(async () => {
    const modelId = await asegurar(id, () => cargarTts(id));
    usar(id);
    const r = textToSpeech({ modelId, text: limpio, inputType: 'text', stream: false });
    const muestras = await r.buffer;
    const tasa = (await r.sampleRate) ?? (id === 'chatterbox_ml' ? 24000 : 44100);
    return { muestras, tasa };
  }, { antes: async () => olvidar(id) }));
  return { wav: crearWav(muestras, tasa), tasa, ms: Date.now() - t0, modelo: CATALOGO[id].nombre, segundos: +(muestras.length / tasa).toFixed(2) };
}
