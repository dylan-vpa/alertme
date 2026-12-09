import { avisarSesionVencida, cabecerasCsrf } from './sesion';
import type { Rol } from './types';
import type { Reporte } from './publico';

export const HALLAZGOS = {
  grieta: 'Grieta', arroyo_obstruido: 'Arroyo obstruido', basura_en_cauce: 'Basura en el cauce',
  erosion: 'Erosión', agua_acumulada: 'Agua acumulada', humo_o_quema: 'Humo o quema', otro: 'Otro',
};
export type Hallazgo = keyof typeof HALLAZGOS;
export interface ResultadoFoto {
  hallazgos: { tipo: Hallazgo; confianza: number }[];
  descripcion: string;
  recomendacion: string;
  requiere_visita: boolean;
}
export interface Foto {
  id: string;
  tipo: 'campo' | 'reporte';
  fecha: string;
  analisis: ResultadoFoto | { estado: 'en_proceso' | 'sin_modelo' | 'pendiente_revision' };
  revision: { estado: 'confirmada' | 'corregida'; resultado: ResultadoFoto; fecha: string } | null;
}
export interface UbicacionFoto { lat: number; lon: number }

export async function comprimirFoto(archivo: File): Promise<Blob> {
  if (archivo.size > 10 * 1024 * 1024) throw new Error('La foto supera los 10 MB.');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(archivo.type)) throw new Error('Elija una foto JPEG, PNG o WebP.');
  const imagen = await createImageBitmap(archivo, { imageOrientation: 'from-image' });
  try {
    if (imagen.width * imagen.height > 40_000_000) throw new Error('La foto supera los 40 megapíxeles.');
    const escala = Math.min(1, 2048 / Math.max(imagen.width, imagen.height));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.max(1, Math.round(imagen.width * escala));
    lienzo.height = Math.max(1, Math.round(imagen.height * escala));
    const ctx = lienzo.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('No se pudo preparar la foto.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, lienzo.width, lienzo.height);
    ctx.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    return await new Promise((ok, mal) => lienzo.toBlob(
      (blob) => blob ? ok(blob) : mal(new Error('No se pudo preparar la foto.')), 'image/jpeg', 0.86,
    ));
  } finally {
    imagen.close();
  }
}

export function fotoBase64(blob: Blob): Promise<string> {
  return new Promise((ok, mal) => {
    const lector = new FileReader();
    lector.onerror = () => mal(new Error('No se pudo leer la foto.'));
    lector.onload = () => ok(String(lector.result).split(',')[1]);
    lector.readAsDataURL(blob);
  });
}

export function obtenerUbicacionFoto(): Promise<UbicacionFoto> {
  return new Promise((ok, mal) => {
    const sinUbicacion = () => mal(new Error('No se pudo obtener la ubicación. Puede guardar la foto sin compartirla.'));
    if (!navigator.geolocation) return sinUbicacion();
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => ok({ lat: coords.latitude, lon: coords.longitude }),
      sinUbicacion, { timeout: 10_000 },
    );
  });
}

async function pedirFoto<T>(ruta: string, rol: Rol, init: RequestInit = {}): Promise<T> {
  const r = await fetch(ruta, {
    ...init,
    headers: {
      'X-Rol': rol,
      ...(init.body && { 'Content-Type': 'application/json' }),
      ...(init.method && cabecerasCsrf()),
    },
  });
  if (r.status === 401) avisarSesionVencida();
  const datos = await r.json().catch(() => null);
  if (!r.ok || !datos) throw new Error(datos?.error || 'No pudimos acceder a la foto.');
  return datos as T;
}

export async function subirFoto(blob: Blob, rol: Rol, idInmueble?: string, ubicacion?: UbicacionFoto) {
  return pedirFoto<Foto>('/api/fotos', rol, {
    method: 'POST',
    body: JSON.stringify({
      foto: await fotoBase64(blob), id_inmueble: idInmueble,
      ...(ubicacion && { compartir_ubicacion: true, ubicacion }),
    }),
  });
}

const rutaFoto = (id: string) => `/api/fotos/${encodeURIComponent(id)}`;
export const listarFotosVisita = (idInmueble: string, rol: Rol, signal?: AbortSignal) => pedirFoto<{ id: string; fecha: string }[]>(
  `/api/fotos?id_inmueble=${encodeURIComponent(idInmueble)}`, rol, { signal },
);
export const consultarFoto = (id: string, rol: Rol, signal?: AbortSignal) => pedirFoto<Foto>(rutaFoto(id), rol, { signal });
export async function consultarImagenFoto(id: string, rol: Rol, signal?: AbortSignal) {
  const r = await fetch(`${rutaFoto(id)}/imagen`, { signal, headers: { 'X-Rol': rol } });
  if (r.status === 401) avisarSesionVencida();
  if (!r.ok) throw new Error('No pudimos abrir la imagen guardada.');
  return r.blob();
}
export const guardarRevisionFoto = (id: string, rol: Rol, resultado?: ResultadoFoto) => pedirFoto<Foto>(
  `${rutaFoto(id)}/revision`, rol, { method: 'PATCH', body: JSON.stringify(resultado ? { resultado } : { confirmar: true }) },
);

export async function reportarConFoto(reporte: { barrio: string; tipo: string; descripcion: string }, foto: Blob, ubicacion?: UbicacionFoto) {
  return pedirFoto<Reporte>('/api/publico/reportes', 'publico', {
    method: 'POST',
    body: JSON.stringify({ ...reporte, foto: await fotoBase64(foto), ...(ubicacion && { compartir_ubicacion: true, ubicacion }) }),
  });
}
