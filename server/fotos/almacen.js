import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as esperar } from 'node:timers/promises';
import { ErrorHttp } from '../api/http.js';
import { analizarFoto } from '../ia/vision.js';
import { sanearFoto } from './imagen.js';

const DIR = path.resolve(import.meta.dirname, '../../data/fotos');
const ID_FOTO = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const pendientes = new Map();
let escrituras = Promise.resolve();

function carpeta(id) {
  if (typeof id !== 'string' || !ID_FOTO.test(id))
    throw new ErrorHttp(404, 'No encontramos la foto.');
  return path.join(process.env.FOTOS_DIR || DIR, id);
}

function rutaImagen(foto) {
  return path.join(carpeta(foto.id), `${foto.id}.${foto.formato}`);
}

async function escribir(foto) {
  const archivo = path.join(carpeta(foto.id), 'foto.json');
  const temporal = `${archivo}.tmp`;
  await fs.writeFile(temporal, JSON.stringify(foto), { mode: 0o600 });
  for (let intento = 0; ; intento++) {
    try {
      await fs.rename(temporal, archivo);
      return;
    } catch (e) {
      // Windows puede bloquear brevemente el reemplazo mientras otro proceso lee el archivo.
      if (process.platform !== 'win32' || !['EACCES', 'EPERM', 'EBUSY'].includes(e.code) || intento === 4) throw e;
      await esperar(15 * (intento + 1));
    }
  }
}

async function leer(id) {
  try {
    return JSON.parse(await fs.readFile(path.join(carpeta(id), 'foto.json'), 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') throw new ErrorHttp(404, 'No encontramos la foto.');
    throw e;
  }
}

export async function guardarFoto(buffer, { tipo, id_inmueble, ubicacion } = {}) {
  const { buffer: limpia, ...imagen } = await sanearFoto(buffer);
  const foto = {
    id: randomUUID(), tipo, fecha: new Date().toISOString(), ...imagen, bytes: limpia.length,
    ...(id_inmueble && { id_inmueble }), ...(ubicacion && { ubicacion }),
    analisis: { estado: 'en_proceso' }, revision: null,
  };
  const dir = carpeta(foto.id);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  try {
    await fs.writeFile(rutaImagen(foto), limpia, { mode: 0o600, flag: 'wx' });
    await escribir(foto);
  } catch (e) {
    await borrarFoto(foto.id);
    throw e;
  }
  return foto;
}

export async function borrarFoto(id) {
  await fs.rm(carpeta(id), { recursive: true, force: true });
}

function enCola(fn) {
  const tarea = escrituras.then(fn);
  escrituras = tarea.catch(() => {});
  return tarea;
}

function actualizar(id, campos) {
  return enCola(async () => {
    const foto = { ...await leer(id), ...campos };
    await escribir(foto);
    return foto;
  });
}

/** La vida del análisis pertenece a la foto guardada, independientemente de la conexión HTTP. */
export function iniciarAnalisis(foto) {
  if (pendientes.has(foto.id)) return;
  const trabajo = (async () => {
    const analisis = await analizarFoto(null, { tipo: foto.tipo, archivo: path.resolve(rutaImagen(foto)) });
    await actualizar(foto.id, { analisis });
  })().catch((e) => {
    console.error('[fotos] No se pudo guardar el análisis local.', e.code || e.name);
  }).finally(() => pendientes.delete(foto.id));
  pendientes.set(foto.id, trabajo);
}

export async function leerFoto(id) {
  const foto = await enCola(() => leer(id));
  if (foto.analisis.estado === 'en_proceso' && !pendientes.has(id))
    foto.analisis = { estado: 'pendiente_revision' };
  return foto;
}

export async function fotosDeInmueble(idInmueble) {
  let entradas;
  try {
    entradas = await fs.readdir(process.env.FOTOS_DIR || DIR, { withFileTypes: true });
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  const fotos = [];
  for (const entrada of entradas) {
    if (!entrada.isDirectory() || !ID_FOTO.test(entrada.name)) continue;
    const foto = await leerFoto(entrada.name).catch((e) => { if (e.status !== 404) throw e; });
    if (foto?.tipo === 'campo' && foto.id_inmueble === idInmueble) fotos.push({ id: foto.id, fecha: foto.fecha });
  }
  return fotos.sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, 20);
}

export async function esperarFoto(foto, signal) {
  const trabajo = pendientes.get(foto.id);
  if (!trabajo) return leerFoto(foto.id);
  if (signal.aborted) return null;
  let detener;
  const abortada = new Promise((res) => { detener = () => res(null); });
  signal.addEventListener('abort', detener, { once: true });
  try {
    return await Promise.race([trabajo.then(() => leerFoto(foto.id)), abortada]);
  } finally {
    signal.removeEventListener('abort', detener);
  }
}

export const leerImagen = (foto) => fs.readFile(rutaImagen(foto));
export const revisarFoto = (id, revision) => actualizar(id, { revision });
