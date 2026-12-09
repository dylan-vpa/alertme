// Voz con IA local (QVAC): dictar al chat y escuchar respuestas y alertas. Todos los roles.
//   GET  /api/voz/estado        → qué funciones están disponibles en este equipo (para mostrar u ocultar botones)
//   POST /api/voz/transcribir   → cuerpo: WAV (audio/wav). Responde { texto, segundos, ms, modelo }
//   POST /api/voz/hablar        → cuerpo JSON { texto, uso?: 'chat' | 'alerta' | 'notificacion' }. Responde audio/wav
// Si el modelo no está descargado o la IA está apagada: 503 { disponible: false, motivo }.
// Privacidad: el audio se procesa en memoria y se descarta; no se guarda ni se registra su contenido.
import { ErrorHttp, json, leerBinario, leerBody } from './http.js';
import { estadoTranscribir, estadoHablar, transcribir, hablar } from '../ia/voz.js';
import { NoDisponible, traducirError } from '../ia/errores.js';

const MAX_AUDIO = 4 * 1024 * 1024; // ~60 s de WAV mono 16 kHz cabe holgado
export const NOTA_LLAMADAS = 'Este es el audio que ZommIA usaría en las llamadas de alerta. Simulado: no se llama ni se envía nada.';

const noDisponible = (res, d) => json(res, { disponible: false, motivo: d.motivo, modelo: d.modelo ?? null }, 503);

function fallo(res, e) {
  if (e instanceof NoDisponible) return json(res, { disponible: false, motivo: e.motivo }, 503);
  if (e instanceof ErrorHttp || (e?.status && e.status < 500)) return json(res, { error: e.message }, e.status);
  const t = traducirError(e);
  console.error('[voz]', t.tipo, e?.message || e);
  return json(res, { error: t.mensaje, codigo: t.codigo }, 500);
}

function conPeticionVoz(fn) {
  return async ({ req, res }) => {
    const control = new AbortController();
    const cancelar = () => control.abort();
    // IncomingMessage también emite close al terminar de leer un cuerpo completo.
    const cerrarReq = () => { if (!req.complete || req.aborted) cancelar(); };
    req.once('close', cerrarReq);
    req.once('aborted', cancelar);
    res.once('close', cancelar);
    try {
      if (req.aborted || res.destroyed) return;
      return await fn(req, res, control.signal);
    } catch (e) {
      if (!control.signal.aborted) return fallo(res, e);
    } finally {
      req.off('close', cerrarReq);
      req.off('aborted', cancelar);
      res.off('close', cancelar);
    }
  };
}

export function rutasVoz(r, voz = { estadoTranscribir, estadoHablar, transcribir, hablar }) {
  r.get('/api/voz/estado', () => {
    const stt = voz.estadoTranscribir(), tts = voz.estadoHablar();
    return {
      transcribir: { disponible: stt.disponible, motivo: stt.motivo, modelo: stt.modelo, experimental: stt.experimental, estado: stt.estado },
      hablar: { disponible: tts.disponible, motivo: tts.motivo, modelo: tts.modelo, experimental: true, estado: tts.estado },
      nota_llamadas: NOTA_LLAMADAS,
      privacidad: 'El audio se procesa en memoria en este equipo y no se guarda.',
    };
  });

  r.post('/api/voz/transcribir', conPeticionVoz(async (req, res, signal) => {
    const d = voz.estadoTranscribir();
    if (!d.disponible) { req.resume(); return noDisponible(res, d); }
    const audio = await leerBinario(req, MAX_AUDIO);
    if (!audio.length) throw new ErrorHttp(400, 'Falta el audio (WAV en el cuerpo de la petición).');
    const out = await voz.transcribir(audio, { signal });
    if (signal.aborted) return;
    console.log(`[voz] transcripción de ${out.segundos} s en ${out.ms} ms`); // sin el texto (privacidad)
    return json(res, out);
  }));

  r.post('/api/voz/hablar', conPeticionVoz(async (req, res, signal) => {
    const d = voz.estadoHablar();
    const { texto, uso } = await leerBody(req, 32 * 1024);
    if (!texto || !String(texto).trim()) throw new ErrorHttp(400, 'Falta el texto');
    if (!d.disponible) return noDisponible(res, d);
    const out = await voz.hablar(String(texto), { signal });
    if (signal.aborted) return;
    const llamada = uso === 'alerta' || uso === 'notificacion';
    res.writeHead(200, {
      'Content-Type': 'audio/wav',
      'Content-Length': out.wav.length,
      'Cache-Control': 'no-store',
      'X-Voz-Modelo': encodeURIComponent(out.modelo),
      'X-Voz-Ms': String(out.ms),
      ...(llamada ? { 'X-Voz-Uso': 'llamada-simulada', 'X-Voz-Nota': encodeURIComponent(NOTA_LLAMADAS) } : {}),
      'Access-Control-Expose-Headers': 'X-Voz-Modelo, X-Voz-Ms, X-Voz-Uso, X-Voz-Nota, X-Rol-Efectivo',
    });
    console.log(`[voz] ${out.segundos} s de audio en ${out.ms} ms${llamada ? ' (llamada simulada)' : ''}`);
    return res.end(out.wav);
  }));
}
