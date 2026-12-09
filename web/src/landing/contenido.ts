// Textos de la landing. Sin cifras inventadas: las cifras salen de la API (datos sintéticos del reto).
import { Flame, Mountain, Waves, type LucideIcon } from 'lucide-react';
import type { Amenaza } from '@/lib/publico';

export const AMENAZAS: Record<Amenaza, { nombre: string; icono: LucideIcon; que: string; senales: string[]; tono: string }> = {
  inundacion: {
    nombre: 'Inundación', icono: Waves, tono: '#4f7da3',
    que: 'Arroyos y cauces que se desbordan con lluvias fuertes. En la ciudad el agua corre con fuerza por las calles.',
    senales: ['Lluvia fuerte por más de media hora', 'El arroyo sube o arrastra basura', 'El agua se represa frente a la casa'],
  },
  deslizamiento: {
    nombre: 'Deslizamiento', icono: Mountain, tono: '#8a7550',
    que: 'La tierra de una ladera se mueve, sobre todo cuando está muy mojada o sin drenaje.',
    senales: ['Grietas nuevas en paredes, pisos o el terreno', 'Puertas que se traban', 'Árboles o postes que se inclinan'],
  },
  incendio_forestal: {
    nombre: 'Incendio de cobertura vegetal', icono: Flame, tono: '#9a6157',
    que: 'Fuego en monte, maleza o humedales secos que puede llegar a las casas cercanas.',
    senales: ['Temporada seca y vientos fuertes', 'Quemas de basura o maleza', 'Olor a humo o ceniza en el aire'],
  },
};

export const PASOS = [
  { titulo: 'Busque su barrio', texto: 'Escríbalo o toque su zona en el mapa. No pedimos datos personales para consultar.' },
  { titulo: 'Entienda su nivel', texto: 'Le decimos en palabras simples cuántas viviendas del barrio están en riesgo alto y si hay alerta por lluvia.' },
  { titulo: 'Prepárese y reciba alertas', texto: 'Siga los pasos para antes, durante y después, e inscríbase para recibir el aviso cuando llueva fuerte.' },
];

export const FAQ: { p: string; r: string }[] = [
  { p: '¿Estos datos son reales?', r: 'Todavía no. La demo usa los datos sintéticos que entregaron los mentores del reto Territorio Previene: barrios, zonas y viviendas inventados con fines académicos. No es un mapa oficial de amenaza. Con los datos de la Alcaldía, la misma herramienta funciona igual.' },
  { p: '¿Pueden ver mi casa o mi familia?', r: 'No. Esta página solo muestra cifras por barrio o zona. Los datos de cada vivienda y de cada hogar los ve únicamente el equipo de gestión del riesgo, con el teléfono enmascarado, como pide la Ley 1581 de 2012.' },
  { p: '¿Por qué no puedo buscar por mi dirección exacta?', r: 'Para ubicar una dirección hace falta un geocodificador o el catastro del municipio. La herramienta funciona sin internet, así que por ahora busca por barrio: si escribe la dirección con el nombre del barrio, lo reconocemos. Cuando el municipio cargue el catastro, la dirección se convierte en barrio de forma automática.' },
  { p: '¿Qué significa el nivel del barrio?', r: 'Muy alto: la mitad o más de las viviendas tienen riesgo alto o muy alto. Alto: una de cada cuatro o más. Medio: una de cada diez o más. Bajo: menos. El riesgo de cada vivienda combina la amenaza, qué tan frágil es la casa y quiénes viven en ella (Ley 1523 de 2012).' },
  { p: '¿Qué pasa con mi reporte?', r: 'Queda registrado con un radicado y sin datos personales: no pedimos su nombre ni su teléfono, y si escribe números o correos en la descripción los ocultamos. El equipo de gestión del riesgo lo revisa y puede programar una visita técnica. Si hay peligro inmediato, llame al 123.' },
  { p: '¿Me van a llegar mensajes de verdad?', r: 'En esta demo no. La inscripción es una simulación: no guardamos su número ni enviamos nada. En operación real los avisos salen por WhatsApp, SMS o llamada a través de ZommIA, solo a quien lo autorizó, y puede darse de baja cuando quiera.' },
  { p: '¿Dónde corre la inteligencia artificial?', r: 'En el mismo computador de la oficina, con QVAC de Tether. No necesita internet y ningún dato sale del equipo.' },
];
