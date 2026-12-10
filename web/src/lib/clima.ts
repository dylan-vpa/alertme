import { avisarSesionVencida } from './sesion';
import type { Rol } from './types';

export type EstadoClima = 'normal' | 'vigilancia' | 'alerta';
/**
 * De dónde sale el clima: una API en tiempo real (Open-Meteo u OpenWeather) o, con las APIs apagadas en
 * Configuración → Integraciones, los datos de muestra en la fecha exacta de la demo. Nunca se mezclan ni se inventan.
 */
export type FuenteClima = 'open-meteo' | 'openweather' | 'muestra';
export const NOMBRE_FUENTE_CLIMA: Record<FuenteClima, string> = { 'open-meteo': 'Open-Meteo', openweather: 'OpenWeather', muestra: 'Datos de muestra' };
export const nombreFuenteClima = (f?: string | null) => NOMBRE_FUENTE_CLIMA[f as FuenteClima] ?? 'Clima';

export interface HoraClima {
  /** Hora local de Colombia. */
  hora: string;
  lluvia_mm_h: number | null;
  probabilidad_pct: number | null;
  temperatura_c: number | null;
  viento_km_h: number | null;
  codigo_tiempo: number | null;
}

export interface ClimaZona {
  id_zona: string;
  nombre_zona: string;
  barrios: string[];
  fuente: FuenteClima;
  actualizado_en: string;
  /** Verdadero si Open-Meteo no respondió y se muestra la última respuesta real guardada. */
  desactualizado: boolean;
  estado: EstadoClima;
  texto: string;
  actual: HoraClima | null;
  max_6h_mm_h: number | null;
  max_24h_mm_h: number | null;
  probabilidad_max_pct: number | null;
  hora_pico: string | null;
  umbral_mm_h: number | null;
  pct_umbral: number | null;
  horas: HoraClima[];
}

export interface ClimaZonaMapa extends ClimaZona {
  centroide: [longitud: number, latitud: number] | null;
}

interface Pronostico<T extends ClimaZona> {
  fuente: FuenteClima;
  actualizado_en: string;
  desactualizado: boolean;
  zona_horaria: 'America/Bogota';
  zonas: T[];
}

export const SIN_CONEXION_CLIMA = 'Sin conexión al servicio de clima';

async function pedirClima<T extends ClimaZona>(ruta: string, rol?: Rol, signal?: AbortSignal): Promise<Pronostico<T>> {
  const res = await fetch(ruta, { signal, headers: rol ? { 'X-Rol': rol } : undefined });
  if (res.status === 401) avisarSesionVencida();
  const cuerpo = await res.json().catch(() => null);
  if (cuerpo?.codigo === 'CLIMA_SIN_DATOS') throw new Error(SIN_CONEXION_CLIMA);
  if (!res.ok || !cuerpo) throw new Error(cuerpo?.error ?? 'No pudimos consultar el clima. Intente de nuevo.');
  return cuerpo;
}

export const clima = {
  zonas: (rol: Exclude<Rol, 'publico'>, signal?: AbortSignal) => pedirClima<ClimaZonaMapa>('/api/clima/zonas', rol, signal),
  publico: (filtro: { barrio: string } | { zona: string }, signal?: AbortSignal) =>
    pedirClima<ClimaZona>(`/api/publico/clima?${new URLSearchParams(filtro)}`, undefined, signal),
};

export function etiquetaClima(zona: ClimaZona) {
  if (zona.max_24h_mm_h === null) return 'Sin datos de lluvia';
  return { normal: 'Normal', vigilancia: 'Vigilancia', alerta: 'Alerta' }[zona.estado];
}

/** «Último dato: 09/12 a las 15:00» en hora de Colombia, para avisar que el pronóstico guardado puede estar viejo. */
export function avisoDesactualizado(zona: Pick<ClimaZona, 'desactualizado' | 'actualizado_en'>) {
  if (!zona.desactualizado) return null;
  const hora = new Date(zona.actualizado_en).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' });
  return `${SIN_CONEXION_CLIMA}. Último dato real: ${hora}`;
}

export const numeroClima = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });
