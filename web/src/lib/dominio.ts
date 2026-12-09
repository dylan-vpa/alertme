import type { CategoriaOficial, Medida, Nivel } from './types';

export const NIVELES: Nivel[] = ['critico', 'alto', 'medio', 'bajo'];

// Escala de riesgo accesible: la luminosidad baja de "bajo" a "crítico" (se distingue en gris y con daltonismo),
// cada nivel tiene además una forma propia (MarcaNivel) y siempre se acompaña de su nombre en texto.
// color: relleno en mapa y gráficos. tinta: color de texto legible sobre fondo claro.
export const NIVEL: Record<Nivel, { nombre: string; color: string; tinta: string; clase: string; texto: string; fondo: string }> = {
  critico: { nombre: 'Crítico', color: '#b91c1c', tinta: '#991b1b', clase: 'bg-critico', texto: 'text-red-800', fondo: 'bg-red-50 border-red-200' },
  alto: { nombre: 'Alto', color: '#ea580c', tinta: '#9a3412', clase: 'bg-alto', texto: 'text-orange-800', fondo: 'bg-orange-50 border-orange-200' },
  medio: { nombre: 'Medio', color: '#eab308', tinta: '#854d0e', clase: 'bg-medio', texto: 'text-yellow-900', fondo: 'bg-yellow-50 border-yellow-300' },
  bajo: { nombre: 'Bajo', color: '#3b82f6', tinta: '#1e40af', clase: 'bg-bajo', texto: 'text-blue-800', fondo: 'bg-blue-50 border-blue-200' },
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

// Categorías oficiales (Decreto 1807 de 2014, art. 18). Misma lógica de color que NIVEL, de más a menos grave.
export const CATEGORIA: Record<CategoriaOficial, { nombre: string; color: string; clase: string }> = {
  alto_no_mitigable: { nombre: 'Alto no mitigable', color: '#7f1d1d', clase: 'bg-red-50 border-red-300 text-red-900' },
  alto_mitigable: { nombre: 'Alto mitigable', color: '#ea580c', clase: 'bg-orange-50 border-orange-200 text-orange-800' },
  medio: { nombre: 'Medio', color: '#eab308', clase: 'bg-yellow-50 border-yellow-300 text-yellow-900' },
  bajo: { nombre: 'Bajo', color: '#3b82f6', clase: 'bg-blue-50 border-blue-200 text-blue-800' },
};
export const CATEGORIAS: CategoriaOficial[] = ['alto_no_mitigable', 'alto_mitigable', 'medio', 'bajo'];

// Ciudadanía: sin jerga. «Crítico» se dice «Muy alto» (nivel de riesgo: muy alto, alto, medio, bajo).
export const NIVEL_PUBLICO: Record<Nivel, string> = { critico: 'Muy alto', alto: 'Alto', medio: 'Medio', bajo: 'Bajo' };
export const nombreNivel = (k: Nivel, rol?: string) => (rol === 'publico' ? NIVEL_PUBLICO[k] : NIVEL[k].nombre);
