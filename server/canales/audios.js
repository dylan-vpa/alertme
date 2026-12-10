// Audios de llamada generados en este equipo con la voz local de QVAC (Supertonic). Twilio los pide por
// GET /api/canales/voz/audio/:id y vencen a los 15 min. Los usan la llamada entrante y la llamada de alerta.
import { randomUUID } from 'node:crypto';

export const VIDA_AUDIO_MS = 15 * 60_000;
const audios = new Map(); // id → { texto, vence, wav? }

export function nuevoAudio(texto, ahora = Date.now()) {
  for (const [k, v] of audios) if (v.vence <= ahora) audios.delete(k);
  if (audios.size >= 500) audios.delete(audios.keys().next().value);
  const id = randomUUID();
  audios.set(id, { texto, vence: ahora + VIDA_AUDIO_MS });
  return id;
}

export function obtenerAudio(id, ahora = Date.now()) {
  const a = audios.get(id);
  return a && a.vence > ahora ? a : null;
}
