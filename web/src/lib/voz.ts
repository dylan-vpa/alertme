// Voz con la IA local (QVAC): grabar con MediaRecorder → WAV 16 kHz mono → /api/voz/transcribir,
// y texto → /api/voz/hablar → audio WAV. El audio no se guarda en ningún lado (ni aquí ni en el servidor).
import { useEffect, useState } from 'react';
import type { Rol } from './types';
import { cabecerasCsrf } from './sesion';

export interface EstadoFuncionVoz { disponible: boolean; motivo: string | null; modelo: string; experimental: boolean; estado?: string }
export interface EstadoVoz { transcribir: EstadoFuncionVoz; hablar: EstadoFuncionVoz; nota_llamadas: string }

const SIN_SERVIDOR: EstadoFuncionVoz = { disponible: false, motivo: 'La IA local no responde en este momento.', modelo: '', experimental: true };
let cache: { rol: Rol; t: number; p: Promise<EstadoVoz> } | null = null;

export function leerEstadoVoz(rol: Rol, forzar = false): Promise<EstadoVoz> {
  if (!forzar && cache && cache.rol === rol && Date.now() - cache.t < 30000) return cache.p;
  const p = fetch('/api/voz/estado', { headers: { 'X-Rol': rol } })
    .then((r) => (r.ok ? r.json() as Promise<EstadoVoz> : Promise.reject(new Error(`HTTP ${r.status}`))))
    .catch(() => ({ transcribir: SIN_SERVIDOR, hablar: SIN_SERVIDOR, nota_llamadas: '' }));
  cache = { rol, t: Date.now(), p };
  return p;
}

export function useEstadoVoz(rol: Rol) {
  const [e, setE] = useState<EstadoVoz | null>(null);
  useEffect(() => { let vivo = true; leerEstadoVoz(rol).then((x) => vivo && setE(x)); return () => { vivo = false; }; }, [rol]);
  return e;
}

/* ---------- grabación → WAV PCM 16 bits, 16 kHz, mono ---------- */
export const puedeGrabar = () => typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

export interface Grabacion { detener: () => Promise<Blob>; cancelar: () => void }

export async function empezarGrabacion(maxSegundos = 45, alLimite?: () => void): Promise<Grabacion> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const rec = new MediaRecorder(stream);
  const partes: Blob[] = [];
  rec.ondataavailable = (e) => { if (e.data.size) partes.push(e.data); };
  const fin = new Promise<Blob>((ok) => { rec.onstop = () => ok(new Blob(partes, { type: rec.mimeType })); });
  const soltar = () => stream.getTracks().forEach((t) => t.stop());
  const limite = setTimeout(() => alLimite?.(), maxSegundos * 1000);
  rec.start();
  return {
    detener: async () => { clearTimeout(limite); if (rec.state !== 'inactive') rec.stop(); const b = await fin; soltar(); return b; },
    cancelar: () => { clearTimeout(limite); if (rec.state !== 'inactive') rec.stop(); soltar(); },
  };
}

/** Cualquier audio que el navegador sepa decodificar (webm/ogg/mp4) → WAV 16 kHz mono. */
export async function aWav16k(b: Blob): Promise<Blob> {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  try {
    const dec = await ctx.decodeAudioData(await b.arrayBuffer());
    const n = Math.max(1, Math.ceil(dec.duration * 16000));
    const off = new OfflineAudioContext(1, n, 16000);
    const src = off.createBufferSource();
    src.buffer = dec; src.connect(off.destination); src.start();
    const r = await off.startRendering();
    const f = r.getChannelData(0);
    const buf = new ArrayBuffer(44 + f.length * 2);
    const v = new DataView(buf);
    const txt = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    txt(0, 'RIFF'); v.setUint32(4, 36 + f.length * 2, true); txt(8, 'WAVE'); txt(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true);
    v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); txt(36, 'data'); v.setUint32(40, f.length * 2, true);
    for (let i = 0; i < f.length; i++) v.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, Math.round(f[i] * 32767))), true);
    return new Blob([buf], { type: 'audio/wav' });
  } finally { void ctx.close(); }
}

async function errorDe(r: Response): Promise<Error> {
  const j = await r.json().catch(() => ({})) as { motivo?: string; error?: string };
  return new Error(j.motivo ?? j.error ?? `HTTP ${r.status}`);
}

export async function transcribir(wav: Blob, rol: Rol): Promise<string> {
  const r = await fetch('/api/voz/transcribir', { method: 'POST', headers: { 'X-Rol': rol, 'Content-Type': 'audio/wav', ...cabecerasCsrf() }, body: wav });
  if (!r.ok) throw await errorDe(r);
  return ((await r.json()) as { texto: string }).texto;
}

export type UsoVoz = 'chat' | 'alerta' | 'notificacion';

/** Pide el audio y lo reproduce. Devuelve una función para detenerlo. */
export async function hablar(texto: string, rol: Rol, uso: UsoVoz = 'chat', alTerminar?: () => void, signal?: AbortSignal): Promise<() => void> {
  const r = await fetch('/api/voz/hablar', { method: 'POST', headers: { 'X-Rol': rol, 'Content-Type': 'application/json', ...cabecerasCsrf() }, body: JSON.stringify({ texto, uso }), signal });
  if (!r.ok) throw await errorDe(r);
  const url = URL.createObjectURL(await r.blob());
  const a = new Audio(url);
  const limpiar = () => { URL.revokeObjectURL(url); alTerminar?.(); };
  a.onended = limpiar; a.onerror = limpiar;
  await a.play();
  return () => { a.pause(); limpiar(); };
}
