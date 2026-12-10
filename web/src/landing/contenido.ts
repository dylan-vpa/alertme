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
  { titulo: 'Busque su dirección', texto: 'Escríbala como la conoce o toque el punto en el mapa. La marcamos en su cuadra; no pedimos datos personales ni guardamos la dirección.' },
  { titulo: 'Entienda su riesgo', texto: 'Le decimos en palabras simples si el punto está dentro, cerca o fuera de una zona de amenaza, y si hay alerta por lluvia.' },
  { titulo: 'Prepárese y reciba alertas', texto: 'Siga los pasos para antes, durante y después, e inscríbase para recibir el aviso cuando llueva fuerte.' },
];

export const FAQ: { p: string; r: string }[] = [
  { p: '¿Cuánto cuesta?', r: 'Nada. Consultar el riesgo de su dirección, inscribirse a las alertas y reportar una situación es gratis y no pide crear una cuenta.' },
  { p: '¿Estos datos son reales?', r: 'Todavía no. Esta demo usa datos sintéticos: las zonas de amenaza, las viviendas y la lluvia son de ejemplo y corresponden a una fecha exacta, que se muestra en la página. Las calles sí son las reales de la ciudad. No es un mapa oficial de amenaza. Con los datos del municipio, AlertMe funciona igual.' },
  { p: '¿Pueden ver mi casa o mi familia?', r: 'No. Esta página solo muestra cifras por barrio o zona. Los datos de cada vivienda los ve únicamente el equipo de gestión del riesgo, como pide la Ley 1581 de 2012.' },
  { p: '¿Puedo buscar por mi dirección?', r: 'Sí, cualquier dirección de Barranquilla. Escríbala como la conoce, por ejemplo «Calle 72 # 46-30». La ubicamos en el cruce de su cuadra con el mapa de calles de OpenStreetMap, la marcamos en el mapa y le decimos si está dentro, cerca o fuera de una zona de amenaza. También puede buscar un lugar por su nombre, usar la ubicación de su teléfono o tocar el mapa. No guardamos su dirección.' },
  { p: '¿Qué significa el nivel del barrio?', r: 'Muy alto: la mitad o más de las viviendas tienen riesgo alto o muy alto. Alto: una de cada cuatro o más. Medio: una de cada diez o más. Bajo: menos. El riesgo de cada vivienda combina la amenaza, qué tan frágil es la casa y quiénes viven en ella.' },
  { p: '¿Me van a llegar mensajes de verdad?', r: 'En esta demo los avisos están en modo de prueba. Su número queda guardado solo en el equipo de la Oficina, con la zona y la cuadra de la dirección que buscó, y solo se usa para los avisos que apruebe una persona. Cuando el servicio opere, el aviso llega por WhatsApp, SMS o llamada, y puede darse de baja cuando quiera.' },
  { p: '¿Y si no tengo celular?', r: 'La alerta general de la zona también llega por perifoneo, emisoras y líderes comunales. Si hay peligro, llame al 123.' },
  { p: '¿Qué pasa con mi reporte?', r: 'Queda registrado con un número de radicado y sin datos personales: no pedimos su nombre ni su teléfono. El equipo de gestión del riesgo lo revisa y puede programar una visita. Si hay peligro inmediato, llame al 123.' },
];
