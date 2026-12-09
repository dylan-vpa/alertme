import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const HOST_SODA = 'www.datos.gov.co';
const DIRECTORIO = path.resolve(import.meta.dirname, '../../data/datos_abiertos');
const ID = /^[a-z0-9]{4}-[a-z0-9]{4}$/;
const DIA = 86400000;

export function urlSoda(id) {
  if (!ID.test(id) || typeof id !== 'string') throw new Error('Identificador Socrata inválido.');
  return `https://${HOST_SODA}/resource/${id}.json`;
}

export function crearClienteSoda({
  fetch: solicitar = (...args) => globalThis.fetch(...args),
  directorio = DIRECTORIO, timeoutMs = 15000, ahora = Date.now,
} = {}) {
  const pendientes = new Map();

  async function pedir(url) {
    if (url.origin !== `https://${HOST_SODA}` || url.username || url.password)
      throw new Error('Destino de datos abiertos inválido.');
    const headers = { Accept: 'application/json' };
    const token = process.env.SOCRATA_APP_TOKEN?.trim();
    if (token) headers['X-App-Token'] = token;
    const respuesta = await solicitar(url, { headers, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    if (!respuesta.ok) throw new Error(`Socrata respondió HTTP ${respuesta.status}.`);
    return respuesta.json();
  }

  async function obtener({ url, id, interpretar, ttlMs, archivo }) {
    const guardado = await readFile(archivo, 'utf8').then(JSON.parse).catch(() => null);
    const edad = ahora() - Date.parse(guardado?.consultado_en);
    if (edad >= 0 && edad < ttlMs) return { ...guardado, origen: 'cache' };
    let registro;
    try {
      const [filas, metadatos] = await Promise.all([
        pedir(url),
        pedir(new URL(`https://${HOST_SODA}/api/views/${id}.json`)).catch(() => null),
      ]);
      if (!Array.isArray(filas)) throw new Error('Formato de datos inesperado.');
      const actualizacion = Number(metadatos?.rowsUpdatedAt);
      registro = {
        consultado_en: new Date(ahora()).toISOString(),
        actualizado_en: actualizacion > 0 ? new Date(actualizacion * 1000).toISOString() : null,
        datos: interpretar(filas),
      };
    } catch {
      return {
        consultado_en: guardado?.consultado_en ?? null,
        actualizado_en: guardado?.actualizado_en ?? null,
        datos: guardado?.datos ?? null,
        origen: guardado ? 'cache_vencida' : null,
      };
    }
    // Guardar exclusivamente el resultado agregado que devuelve el conector.
    const temporal = `${archivo}.${randomUUID()}.tmp`;
    try {
      await mkdir(directorio, { recursive: true });
      await writeFile(temporal, JSON.stringify(registro), { flag: 'wx' });
      await rename(temporal, archivo);
    } catch {
      await rm(temporal, { force: true }).catch(() => {});
    }
    return { ...registro, origen: 'portal' };
  }

  return function consultar({ id, parametros, interpretar, ttlMs = DIA }) {
    const url = new URL(urlSoda(id));
    for (const [clave, valor] of Object.entries(parametros).sort())
      url.searchParams.set(`$${clave}`, valor);
    const clave = createHash('sha256').update(url.href).digest('hex');
    if (!pendientes.has(clave)) {
      const archivo = path.join(directorio, `${id}-${clave}.json`);
      pendientes.set(clave, obtener({ url, id, interpretar, ttlMs, archivo }).finally(() => pendientes.delete(clave)));
    }
    return pendientes.get(clave);
  };
}
