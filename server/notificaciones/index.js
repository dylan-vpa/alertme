// Formato y resumen de los avisos por canal.
import { CANALES, SIN_CANAL, mapearCanal } from './canales.js';
import { CANALES_ENVIO, modoNotificaciones, proveedorActivo } from './proveedores.js';

export { CANALES, SIN_CANAL, mapearCanal } from './canales.js';
export { proveedorActivo, enviar } from './proveedores.js';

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

/** Estado público para el equipo de Prevención. Solo devuelve nombres y estado de configuración. */
export function infoProveedor(env = process.env) {
  return { modo: modoNotificaciones(env), canales: CANALES_ENVIO.map((canal) => {
    const p = proveedorActivo(canal, env);
    return { canal, proveedor: p.id, nombre: p.nombre, disponible: p.faltantes.length === 0,
      faltantes: p.faltantes, mensaje: p.faltantes.length ? p.mensaje : null };
  }) };
}
