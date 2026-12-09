// Voz con QVAC, todo en CPU y en memoria (el audio nunca se escribe en disco):
//   - Voz a texto: Whisper en español (tiny Q8_0 por defecto; IA_STT_MODELO=small para Whisper small).
//   - Texto a voz: Supertonic 2 multilingüe, idioma es (IA_TTS_MODELO=chatterbox para Chatterbox multilingüe).
// Cada modelo se carga la primera vez que se usa y solo si ya está descargado (ver catalogo.js).
import { loadModel, transcribe, textToSpeech } from '@qvac/sdk';
import { CATALOGO, asegurar, disponibilidad, elegido, estadoModelo, olvidar, usar } from './catalogo.js';
import { Cancelado, conReintento, NoDisponible } from './errores.js';
import { wavParaWhisper, crearWav } from './audio.js';

const CPU_THREADS = Number(process.env.IA_VOZ_HILOS || 0) || undefined;
const MAX_TEXTO_TTS = 900;
const colaConfigurada = Number(process.env.VOZ_COLA_MAX || 4);
const MAX_PENDIENTES = Number.isSafeInteger(colaConfigurada) && colaConfigurada >= 0 ? colaConfigurada : 4;

/** Serializa cada motor y comparte el cupo de espera entre ambos. */
export function crearColaVoz(max = MAX_PENDIENTES) {
  const pendientes = [];
  const activos = new Set();

  async function ejecutar(motor, fn, resolver, rechazar) {
    activos.add(motor);
    try { resolver(await fn()); } catch (e) { rechazar(e); }
    finally {
      activos.delete(motor);
      const siguiente = pendientes.findIndex((tarea) => tarea.motor === motor);
      if (siguiente !== -1) pendientes.splice(siguiente, 1)[0].iniciar();
    }
  }

  return (motor, fn, signal) => new Promise((resolver, rechazar) => {
    if (signal?.aborted) return rechazar(new Cancelado());
    if (!activos.has(motor)) return ejecutar(motor, fn, resolver, rechazar);
    if (pendientes.length >= max) {
      return rechazar(new NoDisponible('La voz está ocupada en este momento. Intente de nuevo en unos segundos.'));
    }
    const cancelar = () => {
      pendientes.splice(pendientes.indexOf(tarea), 1);
      rechazar(new Cancelado());
    };
    const tarea = { motor, iniciar() {
      signal?.removeEventListener('abort', cancelar);
      ejecutar(motor, fn, resolver, rechazar);
    } };
    pendientes.push(tarea);
    signal?.addEventListener('abort', cancelar, { once: true });
  });
}
const enCola = crearColaVoz();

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
export async function transcribir(wav, { signal } = {}) {
  const id = elegido('voz_a_texto');
  const t0 = Date.now();
  return enCola('stt', async () => {
    const { pcm, segundos } = wavParaWhisper(wav);
    const texto = await conReintento(async () => {
      const modelId = await asegurar(id, () => cargarWhisper(id));
      usar(id);
      return transcribe({ modelId, audioChunk: pcm });
    }, { antes: async () => olvidar(id) });
    return { texto: limpiarTranscripcion(texto), segundos, ms: Date.now() - t0, modelo: CATALOGO[id].nombre };
  }, signal);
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
export async function hablar(texto, { signal } = {}) {
  const id = elegido('texto_a_voz');
  const limpio = textoParaVoz(texto);
  if (!limpio) { const e = new Error('No hay texto para leer.'); e.status = 400; throw e; }
  const t0 = Date.now();
  const { muestras, tasa } = await enCola('tts', () => conReintento(async () => {
    const modelId = await asegurar(id, () => cargarTts(id));
    usar(id);
    const r = textToSpeech({ modelId, text: limpio, inputType: 'text', stream: false });
    const muestras = await r.buffer;
    const tasa = (await r.sampleRate) ?? (id === 'chatterbox_ml' ? 24000 : 44100);
    return { muestras, tasa };
  }, { antes: async () => olvidar(id) }), signal);
  return { wav: crearWav(muestras, tasa), tasa, ms: Date.now() - t0, modelo: CATALOGO[id].nombre, segundos: +(muestras.length / tasa).toFixed(2) };
}
