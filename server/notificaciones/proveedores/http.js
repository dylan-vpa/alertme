export async function solicitar(url, opciones, fetchImpl, nombre, estadoEsperado) {
  let respuesta;
  try {
    respuesta = await fetchImpl(url, { ...opciones, redirect: 'error', signal: AbortSignal.timeout(5000) });
  } catch {
    throw new Error(`No se pudo establecer comunicación con ${nombre}.`);
  }
  if (respuesta.status === 429) {
    // El 429 trae otro cuerpo (p. ej. { error, retryAfter } o texto plano) y a veces Retry-After: se lee con cuidado.
    const texto = await respuesta.text().catch(() => '');
    let cuerpo = null;
    try { cuerpo = JSON.parse(texto); } catch { /* no es JSON */ }
    const segundos = [respuesta.headers.get('retry-after'), cuerpo?.retryAfter, cuerpo?.retry_after, cuerpo?.retryAfterSeconds]
      .map(Number).find((n) => Number.isFinite(n) && n > 0) ?? 60;
    throw Object.assign(new Error(`${nombre} alcanzó su límite de peticiones (HTTP 429). Reintente en ${Math.ceil(segundos)} s.`),
      { limite: true, reintentar_en_s: Math.ceil(segundos) });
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
