import type { Medida, Nivel } from './types';

export const NIVELES: Nivel[] = ['critico', 'alto', 'medio', 'bajo'];

export const NIVEL: Record<Nivel, { nombre: string; color: string; clase: string; texto: string; fondo: string }> = {
  critico: { nombre: 'Crítico', color: '#ff5470', clase: 'bg-critico', texto: 'text-critico', fondo: 'bg-critico/12' },
  alto: { nombre: 'Alto', color: '#ff9248', clase: 'bg-alto', texto: 'text-alto', fondo: 'bg-alto/12' },
  medio: { nombre: 'Medio', color: '#e8cf5e', clase: 'bg-medio', texto: 'text-medio', fondo: 'bg-medio/12' },
  bajo: { nombre: 'Bajo', color: '#52b8ec', clase: 'bg-bajo', texto: 'text-bajo', fondo: 'bg-bajo/12' },
};

export const MEDIDA: Record<Medida, { nombre: string; verbo: string; descripcion: string }> = {
  reubicar: { nombre: 'Reubicar', verbo: 'Reubicación', descripcion: 'Trasladar el hogar a una vivienda fuera de la zona de amenaza.' },
  mitigar: { nombre: 'Mitigar', verbo: 'Mitigación', descripcion: 'Obras en la vivienda o el entorno que bajan la vulnerabilidad.' },
  vigilar: { nombre: 'Vigilar', verbo: 'Vigilancia', descripcion: 'Visitas técnicas y seguimiento periódico.' },
  comunicar: { nombre: 'Comunicar', verbo: 'Comunicación', descripcion: 'Informar a la familia sobre el riesgo y qué hacer.' },
};

export const AMENAZA: Record<string, string> = {
  inundacion: 'Inundación',
  deslizamiento: 'Deslizamiento',
  incendio_forestal: 'Incendio forestal',
};

const nf = new Intl.NumberFormat('es-CO');
export const n = (x: number | null | undefined) => (x == null || Number.isNaN(x) ? '—' : nf.format(x));
export const pct = (x: number) => `${Math.round(x * 100)} %`;

export function cop(x: number) {
  if (!x) return '—';
  if (x >= 1e9) return `$${(x / 1e9).toLocaleString('es-CO', { maximumFractionDigits: 1 })} mil M`;
  if (x >= 1e6) return `$${Math.round(x / 1e6).toLocaleString('es-CO')} M`;
  return `$${nf.format(x)}`;
}

export const pt = (x: number) => x.toLocaleString('es-CO', { maximumFractionDigits: 1 });

export const nivelDePuntaje = (p: number): Nivel => (p >= 75 ? 'critico' : p >= 50 ? 'alto' : p >= 25 ? 'medio' : 'bajo');
