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
  { p: '¿Cuánto cuesta?', r: 'Nada. Consultar el riesgo de su barrio, inscribirse a las alertas y reportar una situación es gratis y no pide crear una cuenta.' },
  { p: '¿Estos datos son reales?', r: 'Todavía no. Esta demo usa datos de ejemplo: barrios, zonas y viviendas inventados. No es un mapa oficial de amenaza. Con los datos del municipio, AlertMe funciona igual.' },
  { p: '¿Pueden ver mi casa o mi familia?', r: 'No. Esta página solo muestra cifras por barrio o zona. Los datos de cada vivienda los ve únicamente el equipo de gestión del riesgo, como pide la Ley 1581 de 2012.' },
  { p: '¿Puedo buscar por mi dirección?', r: 'Sí. Escríbala como la conoce, por ejemplo «Calle 60 # 28-12». La ubicamos por la calle y la cuadra y, si por ahí pasan varios barrios, le pedimos que elija el suyo. No guardamos su dirección.' },
  { p: '¿Qué significa el nivel del barrio?', r: 'Muy alto: la mitad o más de las viviendas tienen riesgo alto o muy alto. Alto: una de cada cuatro o más. Medio: una de cada diez o más. Bajo: menos. El riesgo de cada vivienda combina la amenaza, qué tan frágil es la casa y quiénes viven en ella.' },
  { p: '¿Me van a llegar mensajes de verdad?', r: 'En esta demo no: la inscripción es una simulación y no guardamos su número. Cuando funcione de verdad, el aviso llega por WhatsApp, SMS o llamada solo a quien lo autorizó, y puede darse de baja cuando quiera.' },
  { p: '¿Y si no tengo celular?', r: 'La alerta general de la zona también llega por perifoneo, emisoras y líderes comunales. Si hay peligro, llame al 123.' },
  { p: '¿Qué pasa con mi reporte?', r: 'Queda registrado con un número de radicado y sin datos personales: no pedimos su nombre ni su teléfono. El equipo de gestión del riesgo lo revisa y puede programar una visita. Si hay peligro inmediato, llame al 123.' },
];
