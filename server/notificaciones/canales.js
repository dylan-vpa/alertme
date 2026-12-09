// Canales de notificación a un hogar. Cada canal sabe cuánto texto admite y cómo darle formato.
// No envía nada: el envío lo hace un proveedor (ver proveedores.js).

const recortar = (s, max) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);
const limpiar = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

export const CANALES = {
  whatsapp: {
    id: 'whatsapp', nombre: 'WhatsApp', max: 1024, formato: 'texto',
    formatear: (m) => recortar(limpiar(m), 1024),
  },
  telegram: {
    id: 'telegram', nombre: 'Telegram', max: 4096, formato: 'texto',
    formatear: (m) => recortar(limpiar(m), 4096),
  },
  sms: {
    // Un SMS con tildes va en UCS-2 (70 caracteres por segmento); se quitan para usar GSM-7 y se limita a 2 segmentos.
    id: 'sms', nombre: 'SMS', max: 306, formato: 'texto plano sin tildes',
    formatear: (m) => recortar(sinTildes(limpiar(m)).replace(/[«»“”]/g, '"'), 306),
  },
  llamada: {
    // Guion para voz sintética: se leen los números de emergencia cifra por cifra.
    id: 'llamada', nombre: 'Llamada', max: 600, formato: 'guion de voz',
    formatear: (m) => recortar(`Mensaje de la Alcaldía. ${limpiar(m).replace(/\b123\b/g, 'uno, dos, tres')}`, 600),
  },
  app: {
    id: 'app', nombre: 'App', max: 178, formato: 'notificación push',
    formatear: (m) => recortar(limpiar(m), 178),
  },
};

export const SIN_CANAL = { id: 'sin_canal', nombre: 'Sin canal' };

/** Lleva un valor de `canal_contacto_preferido` a un canal. Vacíos o desconocidos (p. ej. "Visita presencial") → null. */
export function mapearCanal(valor) {
  const k = sinTildes(limpiar(valor).toLowerCase());
  const mapa = { whatsapp: 'whatsapp', telegram: 'telegram', sms: 'sms', llamada: 'llamada', app: 'app' };
  return mapa[k] ?? null;
}
