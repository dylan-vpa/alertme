// Utilidades de audio en memoria (sin archivos temporales): leer WAV, pasar a mono 16 kHz y armar WAV.
// El navegador graba con MediaRecorder, decodifica y envía WAV PCM 16 bits; Whisper recibe PCM s16le mono 16 kHz.
import { ErrorHttp } from '../api/http.js';

export const TASA_WHISPER = 16000;

/** Lee un WAV PCM (8/16/24/32 bits enteros o 32 bits float). Devuelve muestras float por canal intercaladas. */
export function leerWav(buf, { maxSegundos = Infinity } = {}) {
  if (!Buffer.isBuffer(buf) || buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE')
    throw new ErrorHttp(415, 'El audio debe ser WAV (PCM). La app lo convierte sola en el navegador.');
  let p = 12, fmt = null, datos = null;
  while (p + 8 <= buf.length) {
    const id = buf.toString('ascii', p, p + 4);
    const n = buf.readUInt32LE(p + 4);
    const ini = p + 8;
    if (id === 'fmt ' && n >= 16 && ini + 16 <= buf.length) fmt = { formato: buf.readUInt16LE(ini), canales: buf.readUInt16LE(ini + 2), tasa: buf.readUInt32LE(ini + 4), bits: buf.readUInt16LE(ini + 14) };
    else if (id === 'data') { datos = buf.subarray(ini, Math.min(buf.length, ini + n)); break; }
    p = ini + n + (n % 2);
  }
  if (!fmt || !datos) throw new ErrorHttp(415, 'WAV sin bloques fmt/data.');
  const { formato, canales, tasa, bits } = fmt;
  const flotante = formato === 3; // 0xFFFE (extensible) se lee como PCM entero
  if (![1, 3, 0xfffe].includes(formato) || !canales || !tasa) throw new ErrorHttp(415, 'Solo se admite WAV PCM sin comprimir.');
  if (flotante ? bits !== 32 : ![8, 16, 24, 32].includes(bits)) throw new ErrorHttp(415, `WAV de ${bits} bits no admitido.`);
  const bytes = bits / 8;
  const total = Math.floor(datos.length / bytes);
  const segundos = Math.floor(total / canales) / tasa;
  if (segundos > maxSegundos) throw new ErrorHttp(413, `El audio dura ${Math.round(segundos)} s; el máximo es ${maxSegundos} s.`);
  const m = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const o = i * bytes;
    if (flotante) m[i] = datos.readFloatLE(o);
    else if (bits === 16) m[i] = datos.readInt16LE(o) / 32768;
    else if (bits === 8) m[i] = (datos[o] - 128) / 128;
    else if (bits === 24) m[i] = datos.readIntLE(o, 3) / 8388608;
    else m[i] = datos.readInt32LE(o) / 2147483648;
  }
  return { tasa, canales, muestras: m, segundos };
}

/** Mezcla a mono y remuestrea (lineal) a `destino` Hz. Devuelve Float32Array. */
export function aMono(muestras, canales, tasa, destino = TASA_WHISPER) {
  const n = Math.floor(muestras.length / canales);
  const mono = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let c = 0; c < canales; c++) s += muestras[i * canales + c]; mono[i] = s / canales; }
  if (tasa === destino) return mono;
  const r = tasa / destino;
  const out = new Float32Array(Math.floor(n / r));
  for (let i = 0; i < out.length; i++) {
    const x = i * r, a = Math.floor(x), f = x - a;
    out[i] = mono[a] * (1 - f) + (mono[Math.min(a + 1, n - 1)] ?? 0) * f;
  }
  return out;
}

/** Float32 [-1, 1] → Buffer PCM s16le. */
export function aPcm16(f) {
  const b = Buffer.alloc(f.length * 2);
  for (let i = 0; i < f.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(f[i] * 32767))), i * 2);
  return b;
}

/** WAV → PCM s16le mono 16 kHz, listo para Whisper. */
export function wavParaWhisper(buf, { maxSegundos = 60 } = {}) {
  const w = leerWav(buf, { maxSegundos });
  if (w.segundos < 0.2) throw new ErrorHttp(400, 'El audio es demasiado corto.');
  return { pcm: aPcm16(aMono(w.muestras, w.canales, w.tasa)), segundos: +w.segundos.toFixed(2) };
}

/** Cabecera WAV PCM 16 bits mono. */
export function cabeceraWav(bytesDatos, tasa) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + bytesDatos, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(tasa, 24); h.writeUInt32LE(tasa * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(bytesDatos, 40);
  return h;
}

/** Muestras enteras de 16 bits (Int16Array o number[]) → WAV en memoria. */
export function crearWav(muestras, tasa) {
  const datos = Buffer.alloc(muestras.length * 2);
  for (let i = 0; i < muestras.length; i++) datos.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(muestras[i] ?? 0))), i * 2);
  return Buffer.concat([cabeceraWav(datos.length, tasa), datos]);
}
