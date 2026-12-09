// Métricas en memoria (se pierden al reiniciar): latencia de las respuestas del chat.
const MAX = 200;
const muestras = [];
export const inicio = Date.now();

/** Registra una respuesta del chat: ms totales y si vino de la IA, de caché o de plantilla. */
export function registrarRespuesta({ ms, ms_primer_texto, origen }) {
  muestras.push({ ms, ms_primer_texto: ms_primer_texto ?? null, origen: origen ?? null, t: Date.now() });
  if (muestras.length > MAX) muestras.shift();
}

const media = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

export function resumenLatencia() {
  const ia = muestras.filter((m) => m.origen === 'qvac');
  return {
    respuestas: muestras.length,
    ms_media: media(muestras.map((m) => m.ms)),
    ms_media_ia: media(ia.map((m) => m.ms)),
    ms_media_primer_texto: media(muestras.map((m) => m.ms_primer_texto).filter((x) => typeof x === 'number')),
    por_origen: muestras.reduce((o, m) => ({ ...o, [m.origen ?? 'otro']: (o[m.origen ?? 'otro'] || 0) + 1 }), {}),
  };
}
