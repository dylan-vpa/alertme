// Proveedores de envío. Se elige con variables de entorno (solo process.env; nunca claves en el código):
//   NOTIF_PROVEEDOR = zommia | simulado   (por defecto: simulado)
//   NOTIF_MODO      = real | simulado     (por defecto: simulado; solo "real" intentaría enviar)
//   ZOMMIA_API_URL, ZOMMIA_API_KEY        (solo para el modo real, que aún no existe)

const simulado = {
  id: 'simulado', nombre: 'Simulado',
  // No hay envío real posible: siempre simula.
  async enviarReal() { throw new Error('El proveedor "simulado" no envía mensajes reales'); },
};

const zommia = {
  id: 'zommia', nombre: 'ZommIA',
  /**
   * TODO(ZommIA): integración real pendiente (después del hackathon).
   * Aquí iría la llamada HTTP a `${process.env.ZOMMIA_API_URL}` con `process.env.ZOMMIA_API_KEY`,
   * un lote por canal y solo para hogares con acepta_notificaciones = True.
   * Hoy no se hace ninguna llamada de red.
   */
  async enviarReal() { throw new Error('ZommIA: integración real pendiente'); },
};

export const PROVEEDORES = { simulado, zommia };

/** Proveedor activo según el entorno. `modo` es 'real' solo con NOTIF_PROVEEDOR=zommia y NOTIF_MODO=real. */
export function proveedorActivo(env = process.env) {
  const p = PROVEEDORES[String(env.NOTIF_PROVEEDOR || '').trim().toLowerCase()] ?? simulado;
  const modo = p.id !== 'simulado' && String(env.NOTIF_MODO || '').trim().toLowerCase() === 'real' ? 'real' : 'simulado';
  return { ...p, modo };
}

/**
 * Envía un lote por canal. En modo simulado no sale nada: solo devuelve el conteo.
 * @param {{canal: string, hogares: number, mensaje_formateado: string}[]} lotes
 */
export async function enviar(lotes, env = process.env) {
  const p = proveedorActivo(env);
  if (p.modo !== 'real') return { proveedor: p.id, modo: 'simulado', enviados: lotes.reduce((s, l) => s + l.hogares, 0) };
  return p.enviarReal(lotes, env);
}
