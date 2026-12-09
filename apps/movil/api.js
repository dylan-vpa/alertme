import { esIpLan } from './lan.js';

export function origenServidor(entrada, ipsLan = []) {
  let url;
  try { url = new URL(entrada.trim()); }
  catch { throw new Error('Escribe una dirección completa que empiece por https://.'); }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Escribe solo la dirección y, si hace falta, el puerto.');
  }
  if (url.protocol === 'https:') return url.origin;
  if (url.protocol === 'http:' && esIpLan(url.hostname) && ipsLan.includes(url.hostname)) return url.origin;
  throw new Error('Usa HTTPS o la dirección privada autorizada por la Alcaldía para esta instalación.');
}

export function crearApi(origen, consultar = fetch) {
  async function json(ruta, signal) {
    const limite = AbortSignal.timeout(8000);
    const respuesta = await consultar(`${origen}${ruta}`, {
      credentials: 'omit', redirect: 'error', cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, limite]) : limite,
    });
    if (!respuesta.ok) throw new Error('El servidor no pudo completar la consulta.');
    return respuesta.json();
  }
  return {
    async validar() {
      const estado = await json('/api/estado');
      if (!Number.isInteger(estado?.datos?.zonas) || typeof estado?.ia?.llm !== 'string') {
        throw new Error('La dirección no corresponde a un servidor de AlertMe.');
      }
    },
    barrios: (signal) => json('/api/publico/barrios', signal),
    barrio: (nombre, signal) => json(`/api/publico/barrio?${new URLSearchParams({ nombre })}`, signal),
  };
}

// Una lectura repetida no genera otra notificación. Una zona que sale de alerta puede volver a avisar.
export function alertasBarrio(resumen, anteriores) {
  const activas = resumen.zonas.filter((zona) => zona.lluvia?.en_alerta === true);
  return { actuales: activas.map((zona) => zona.id_zona), nueva: activas.find((zona) => !anteriores.includes(zona.id_zona)) };
}
