// Capa de notificaciones: canales (whatsapp, telegram, sms, llamada, app) y proveedores por canal (ZommIA, Sendblue, Twilio).
// El envío real solo ocurre tras la aprobación de Prevención (server/api/notificaciones.js).
import { CANALES, SIN_CANAL, mapearCanal } from './canales.js';
import { configurarNotificaciones, NOMBRES_PROVEEDOR } from './proveedores.js';

export { CANALES, SIN_CANAL, mapearCanal } from './canales.js';
export { configurarNotificaciones, enviar } from './proveedores.js';

/**
 * Agrupa hogares (que ya aceptaron notificaciones) por canal y formatea el mensaje para cada uno.
 * Siempre lista los cinco canales, aunque tengan 0 hogares; "sin canal" solo si hay alguno.
 */
export function porCanal(hogares, mensaje) {
  const cuenta = Object.fromEntries(Object.keys(CANALES).map((k) => [k, 0]));
  let sin = 0;
  for (const h of hogares) {
    const c = mapearCanal(h.canal_contacto_preferido);
    if (c) cuenta[c]++; else sin++;
  }
  const filas = Object.values(CANALES).map((c) => ({ canal: c.id, nombre: c.nombre, hogares: cuenta[c.id], mensaje_formateado: c.formatear(mensaje) }));
  if (sin) filas.push({ canal: SIN_CANAL.id, nombre: SIN_CANAL.nombre, hogares: sin, mensaje_formateado: null });
  return filas;
}

/** Proveedor de SMS y modo de envío para las respuestas de la API (sin URL ni clave). */
export function infoProveedor(env = process.env) {
  const config = configurarNotificaciones(env);
  const id = config.proveedores.sms;
  return { id, nombre: NOMBRES_PROVEEDOR[id] ?? 'Sin proveedor', modo: config.modo };
}
