export async function solicitar(url, opciones, fetchImpl, nombre, estadoEsperado) {
  let respuesta;
  try {
    respuesta = await fetchImpl(url, { ...opciones, redirect: 'error', signal: AbortSignal.timeout(5000) });
  } catch {
    throw new Error(`No se pudo establecer comunicación con ${nombre}.`);
  }
  if (respuesta.status === 429) {
    await respuesta.body?.cancel().catch(() => {});
    throw new Error(`${nombre} alcanzó su límite de peticiones (HTTP 429).`);
  }
  if (!respuesta.ok || (estadoEsperado && respuesta.status !== estadoEsperado)) {
    await respuesta.body?.cancel().catch(() => {});
    throw new Error(`${nombre} rechazó la solicitud (HTTP ${respuesta.status}).`);
  }
  const cuerpo = await respuesta.json().catch(() => null);
  if (!cuerpo || cuerpo.success === false) throw new Error(`${nombre} no confirmó la operación.`);
  return cuerpo;
}

export function identificador(valor) {
  return typeof valor === 'string' && /^[\w-]{1,128}$/.test(valor) ? valor : null;
}
