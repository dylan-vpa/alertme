// Catálogo fijo de los flujos de análisis del agente: tipos de disparador, pasos, canales y variables.
// Lo usan el almacén (flujos.js), la validación y la API. No envía nada.
import { CANALES } from '../notificaciones/canales.js';

export const DISPARADORES = {
  pronostico: { nombre: 'Pronóstico de clima', descripcion: 'Se evalúa cuando llega un pronóstico de lluvia por zona.' },
  lluvia_observada: { nombre: 'Lluvia observada', descripcion: 'Se evalúa con cada lectura horaria de las estaciones de lluvia.' },
  horario: { nombre: 'A una hora fija', descripcion: 'Se evalúa todos los días a la hora indicada.' },
  manual: { nombre: 'Manual', descripcion: 'Solo cuando un funcionario lo pide (en el chat o en la vista correspondiente).' },
};

// Orden fijo: cada paso usa el resultado del anterior. Un flujo puede no tener alguno, pero no cambiarlos de orden.
export const PASOS = {
  calcular_riesgo: { nombre: 'Calcular el riesgo', descripcion: 'Toma el puntaje y el nivel de riesgo de cada vivienda del modelo vigente.' },
  filtrar_zonas: { nombre: 'Elegir las zonas', descripcion: 'Deja solo las zonas que cumplen las condiciones (umbral de lluvia y tipo de amenaza).' },
  priorizar_viviendas: { nombre: 'Priorizar viviendas', descripcion: 'Ordena las viviendas u hogares de las zonas elegidas.' },
  redactar: { nombre: 'Redactar el borrador', descripcion: 'Arma el mensaje con la plantilla de cada canal.' },
  aprobacion: { nombre: 'Aprobación humana', descripcion: 'Una persona del equipo de Prevención revisa y aprueba antes de enviar.' },
  enviar: { nombre: 'Enviar por los canales', descripcion: 'Entrega el mensaje aprobado por los canales elegidos.' },
};
export const ORDEN_PASOS = Object.keys(PASOS);

export const NIVELES = ['critico', 'alto', 'medio', 'bajo'];
export const AMENAZAS = ['inundacion', 'deslizamiento', 'incendio_forestal'];
export const ROLES_INTERNOS = { prevencion: 'Equipo de Prevención', campo: 'Funcionarios de campo' };
export const ORDENES = {
  puntaje: 'Mayor puntaje de riesgo primero',
  vulnerables_primero: 'Hogares con menores de 5, adultos mayores o personas con discapacidad primero',
};
export const MOTIVOS_VISITA = { sin_visita: 'Sin visita técnica', construccion_2026: 'Construcción de 2026' };

// Canales de los flujos. WhatsApp, SMS y llamada toman el límite de server/notificaciones/canales.js.
// «En la app» es el aviso dentro de AlertMe para el equipo (vista Lluvia y chat); no sale del equipo.
export const CANALES_FLUJO = {
  whatsapp: { id: 'whatsapp', nombre: CANALES.whatsapp.nombre, max: CANALES.whatsapp.max, hogares: true },
  sms: { id: 'sms', nombre: CANALES.sms.nombre, max: CANALES.sms.max, hogares: true, nota: 'Se envía sin tildes (GSM-7) y en máximo 2 segmentos.' },
  llamada: { id: 'llamada', nombre: CANALES.llamada.nombre, max: CANALES.llamada.max, hogares: true, nota: 'Voz sintética: empieza con «Mensaje de la Alcaldía.» y lee el 123 cifra por cifra.' },
  app_interna: { id: 'app_interna', nombre: 'En la app', max: 1024, hogares: false, nota: 'Aviso para el equipo dentro de AlertMe.' },
};

export const LINEA_EMERGENCIA = '123';

export const VARIABLES = {
  zona: 'Nombre de la zona',
  id_zona: 'Código de la zona (p. ej. ZI-01)',
  barrios: 'Barrios de la zona',
  nivel: 'Nivel de riesgo más alto entre las viviendas que cubre el mensaje',
  accion: 'Qué se pide hacer: al equipo en los flujos internos, a la familia en los avisos a hogares',
  linea_emergencia: 'Línea de emergencias (123)',
  lluvia_mm_h: 'Lluvia medida o pronosticada en la zona (mm/h)',
  umbral_mm_h: 'Umbral de lluvia de la zona (mm/h)',
  viviendas: 'Número de viviendas que cubre el mensaje',
  vivienda: 'Código de la vivienda (solo en la explicación de una vivienda)',
  puntaje: 'Puntaje de riesgo de la vivienda (0 a 100)',
  medida: 'Medida recomendada para la vivienda',
};

/** Largo real del texto en el canal, antes del recorte (misma transformación que canales.js). */
const limpiar = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
export function textoEnCanal(canal, texto) {
  const t = limpiar(texto);
  if (canal === 'sms') return sinTildes(t).replace(/[«»“”]/g, '"');
  if (canal === 'llamada') return `Mensaje de la Alcaldía. ${t.replace(/\b123\b/g, 'uno, dos, tres')}`;
  return t;
}
/** Segmentos de SMS en GSM-7 (160 caracteres uno solo; 153 cada uno si son varios). */
export const segmentosSms = (n) => (n <= 160 ? 1 : Math.ceil(n / 153));
