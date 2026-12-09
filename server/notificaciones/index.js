// Capa de notificaciones: canales (whatsapp, telegram, sms, llamada, app) + proveedor (zommia | simulado).
// Todo es simulado: no se envía ningún mensaje.
import { CANALES, SIN_CANAL, mapearCanal } from './canales.js';
import { proveedorActivo } from './proveedores.js';

export { CANALES, SIN_CANAL, mapearCanal } from './canales.js';
export { PROVEEDORES, proveedorActivo, enviar } from './proveedores.js';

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

/** Datos del proveedor para la respuesta de la API (sin URL ni clave). El endpoint de simulación siempre es 'simulado'. */
export function infoProveedor(env = process.env) {
  const p = proveedorActivo(env);
  return { id: p.id, nombre: p.nombre, modo: 'simulado' };
}
