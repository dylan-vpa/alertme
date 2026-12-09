import { ErrorHttp } from '../../api/http.js';

export async function peticionMensaje(url, opciones, proveedor, pedir = fetch) {
  let respuesta;
  let datos;
  try {
    respuesta = await pedir(url, { ...opciones, redirect: 'error', signal: AbortSignal.timeout(8000) });
    datos = await respuesta.json().catch(() => null);
  } catch {
    throw new ErrorHttp(502, 'No se pudo confirmar la respuesta del proveedor.', { codigo: 'MENSAJERIA_RESPUESTA_INCIERTA' });
  }
  if (respuesta.status === 429)
    throw new ErrorHttp(429, 'El proveedor alcanzó su límite temporal. Vuelva a intentarlo más tarde.', { codigo: 'MENSAJERIA_LIMITE_PROVEEDOR' });
  if (respuesta.status >= 500)
    throw new ErrorHttp(502, 'El proveedor no confirmó la operación.', { codigo: 'MENSAJERIA_RESPUESTA_INCIERTA' });
  if (!respuesta.ok || datos?.success === false)
    throw new ErrorHttp(502, 'El proveedor rechazó la operación.', { codigo: 'MENSAJERIA_RECHAZADA', proveedor });
  if (!datos || typeof datos !== 'object')
    throw new ErrorHttp(502, 'El proveedor devolvió una respuesta inesperada.', { codigo: 'MENSAJERIA_RESPUESTA_INCIERTA' });
  return datos;
}
