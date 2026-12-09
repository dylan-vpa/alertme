import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { cancel, completion, loadModel } from '@qvac/sdk';
import { archivoEnCache, asegurar, CATALOGO, DIR_MODELOS, disponibilidad, olvidar } from './catalogo.js';
import { traducirError } from './errores.js';
import { sanearFoto } from '../fotos/imagen.js';

export const HALLAZGOS_FOTO = {
  grieta: 'Grieta',
  arroyo_obstruido: 'Arroyo obstruido',
  basura_en_cauce: 'Basura en el cauce',
  erosion: 'Erosión',
  agua_acumulada: 'Agua acumulada',
  humo_o_quema: 'Humo o quema',
  otro: 'Otro',
};
const tipos = Object.keys(HALLAZGOS_FOTO);

// VisionPsy Nano (460 M) describe bien una foto con una pregunta corta en inglés, pero con un esquema JSON largo
// en español repite el enunciado y marca todos los tipos (medido el 9 de diciembre de 2026, ver docs/arquitectura.md).
// Por eso se le hacen dos preguntas cortas y los hallazgos se sacan de sus respuestas con reglas fijas.
const PREGUNTA_DESCRIPCION = 'Describe this photo in one sentence.';
const PREGUNTA_HALLAZGOS = 'Is there a crack, flooding, garbage in a stream, erosion or smoke in this image? Answer with the words that apply.';
const PALABRAS = {
  grieta: /\bcrack(?:s|ed|ing)?\b|\bfissure/i,
  arroyo_obstruido: /\bblocked (?:stream|channel|drain|creek)|\bclogged|\bobstruct/i,
  basura_en_cauce: /\bgarbage|\btrash|\bdebris|\bwaste|\blitter|\brubbish/i,
  erosion: /\berosion|\blandslide|\bmudslide|\bcollapsed (?:slope|ground)/i,
  agua_acumulada: /\bstanding water|\bflood(?:ed|ing|s)?\b|\bpuddle|\bwaterlogged/i,
  humo_o_quema: /\bsmoke|\bfire\b|\bburning|\bflames?\b/i,
};
const RECOMENDACION = {
  grieta: 'verificar en sitio el ancho y el avance de la grieta',
  arroyo_obstruido: 'programar la limpieza del cauce antes de la próxima lluvia',
  basura_en_cauce: 'coordinar la recolección de basura en el cauce',
  erosion: 'revisar la estabilidad del talud y de las viviendas cercanas',
  agua_acumulada: 'revisar el drenaje de la zona',
  humo_o_quema: 'avisar a Bomberos (línea 123) si la quema sigue activa',
};
const NEGACION = /^\s*(?:none|no)\b/i;

/** Pasa las dos respuestas del modelo a la estructura de análisis. La confianza refleja si ambas coinciden. */
export function interpretarRespuestas(descripcion, respuesta) {
  const desc = String(descripcion ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
  const resp = NEGACION.test(respuesta ?? '') ? '' : String(respuesta ?? '');
  const hallazgos = [];
  for (const [tipo, re] of Object.entries(PALABRAS)) {
    const enRespuesta = re.test(resp), enDescripcion = re.test(desc);
    if (enRespuesta || enDescripcion)
      hallazgos.push({ tipo, confianza: enRespuesta && enDescripcion ? 0.8 : enRespuesta ? 0.5 : 0.4 });
  }
  hallazgos.sort((x, y) => y.confianza - x.confianza);
  const pasos = hallazgos.map((h) => RECOMENDACION[h.tipo]);
  return {
    hallazgos,
    descripcion: desc ? `Descripción del modelo local (en inglés): «${desc}»` : 'El modelo local no describió la foto.',
    recomendacion: pasos.length
      ? `${pasos.join('; ').replace(/^./, (c) => c.toUpperCase())}. Confirme con la foto antes de actuar.`
      : 'No se ven indicios claros. Revise la foto antes de descartarla.',
    requiere_visita: hallazgos.some((h) => h.confianza >= 0.5 && h.tipo !== 'humo_o_quema'),
  };
}

export function validarAnalisis(a) {
  const texto = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 600;
  if (!a || !Array.isArray(a.hallazgos) || a.hallazgos.length > tipos.length ||
      !texto(a.descripcion) || !texto(a.recomendacion) || typeof a.requiere_visita !== 'boolean') return null;
  const hallazgos = [];
  for (const h of a.hallazgos) {
    if (!h || !tipos.includes(h.tipo) || !Number.isFinite(h.confianza) || h.confianza < 0 || h.confianza > 1 ||
        hallazgos.some(({ tipo }) => tipo === h.tipo)) return null;
    hallazgos.push({ tipo: h.tipo, confianza: h.confianza });
  }
  return { hallazgos, descripcion: a.descripcion.trim(), recomendacion: a.recomendacion.trim(), requiere_visita: a.requiere_visita };
}

let cola = Promise.resolve();
const ID = 'visionpsy_nano';
const sinModelo = () => ({ estado: 'sin_modelo' });
const cancelado = () => ({ estado: 'pendiente_revision' });

function conCancelacion(p, requestId, signal) {
  const detener = () => { cancel({ requestId }).catch(() => {}); };
  signal.addEventListener('abort', detener, { once: true });
  if (signal.aborted) detener();
  return p.finally(() => signal.removeEventListener('abort', detener));
}

async function inferir(buffer, signal, archivo) {
  let directorio, modeloCargado = false;
  try {
    signal.throwIfAborted();
    const modelId = await asegurar(ID, () => {
      // Las rutas de disco impiden que el SDK descargue archivos durante una solicitud.
      const [modelo, proyector] = CATALOGO[ID].archivos.map((a) => path.resolve(DIR_MODELOS(), archivoEnCache(a)));
      const carga = loadModel({
        modelSrc: modelo, modelType: 'llamacpp-completion',
        modelConfig: { gpuLayers: 0, device: 'cpu', ctxSize: 8192, projectionModelSrc: proyector },
      });
      return conCancelacion(carga, carga.requestId, signal);
    });
    modeloCargado = true;
    signal.throwIfAborted();
    if (!archivo) {
      const limpia = await sanearFoto(buffer);
      signal.throwIfAborted();
      directorio = await fs.mkdtemp(path.join(os.tmpdir(), 'alertme-vision-'));
      archivo = path.join(directorio, `foto.${limpia.formato}`);
      await fs.writeFile(archivo, limpia.buffer, { mode: 0o600 });
    }
    signal.throwIfAborted();
    const preguntar = async (texto, predict) => {
      const r = completion({
        modelId, stream: true,
        history: [{ role: 'user', content: [{ type: 'media', path: archivo }, { type: 'text', text: texto }] }],
        generationParams: { temperature: 0.1, predict },
      });
      return conCancelacion((async () => {
        let salida = '';
        for await (const token of r.tokenStream) salida += token;
        return salida;
      })(), r.requestId, signal);
    };
    const descripcion = await preguntar(PREGUNTA_DESCRIPCION, 90);
    signal.throwIfAborted();
    const respuesta = await preguntar(PREGUNTA_HALLAZGOS, 30);
    if (process.env.IA_VISION_DEPURAR === '1') console.error('[visión]', JSON.stringify({ descripcion, respuesta }));
    signal.throwIfAborted();
    return validarAnalisis(interpretarRespuestas(descripcion, respuesta)) ?? cancelado();
  } catch (e) {
    if (traducirError(e).reintentar === 'recargar') olvidar(ID);
    return !modeloCargado && !signal.aborted ? sinModelo() : cancelado();
  } finally {
    if (directorio) await fs.rm(directorio, { recursive: true, force: true }).catch(() => {});
  }
}

/** Analiza una foto saneada con el modelo local. El timeout incluye carga y espera en cola. */
export async function analizarFoto(buffer, { signal, archivo } = {}) {
  if ((process.env.IA_VISION_MODELO || ID).trim().toLowerCase() !== ID || !disponibilidad(ID).disponible) return sinModelo();
  const configurado = Number(process.env.IA_VISION_TIMEOUT_MS);
  const ms = Number.isInteger(configurado) && configurado > 0 && configurado <= 2_147_483_647 ? configurado : 120_000;
  const control = new AbortController();
  const alAbortar = () => control.abort();
  signal?.addEventListener('abort', alAbortar, { once: true });
  if (signal?.aborted) alAbortar();
  const reloj = setTimeout(alAbortar, ms);
  reloj.unref();
  let despertar;
  const abortado = new Promise((res) => { despertar = () => res(cancelado()); });
  control.signal.addEventListener('abort', despertar, { once: true });
  if (control.signal.aborted) despertar();
  const tarea = cola.then(() => inferir(buffer, control.signal, archivo));
  cola = tarea.catch(() => {});
  try {
    return await Promise.race([tarea, abortado]);
  } finally {
    clearTimeout(reloj);
    signal?.removeEventListener('abort', alAbortar);
    control.signal.removeEventListener('abort', despertar);
  }
}
