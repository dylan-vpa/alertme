// Visitas técnicas del funcionario de campo.
// - Pendientes: inmuebles sin visita técnica o construidos en 2026, ordenados por puntaje.
// - Registro: se guarda en data/visitas/visitas.json (datos sintéticos de la demo), agregado a lo que ya haya.
// La visita NO recalcula el modelo: queda «pendiente de revisión por el equipo de prevención».
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErrorHttp } from './http.js';
import { inmuebleCampo, normalizarTexto } from './privacidad.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const ARCHIVO_VISITAS = process.env.VISITAS_ARCHIVO || path.join(ROOT, 'data/visitas/visitas.json');

export const ESTADOS = ['Bueno', 'Regular', 'Malo'];
export const MATERIALES = ['Bloque/concreto', 'Mixto', 'Bahareque', 'Madera', 'Materiales recuperados'];
export const ESTADO_REVISION = 'pendiente_revision';
export const TEXTO_REVISION = 'Pendiente de revisión por el equipo de prevención';
const ANIO_NUEVAS = 2026;

/** Motivos por los que un inmueble está pendiente de visita (vacío si no lo está). */
export function motivosPendiente(x) {
  const m = [];
  if (!x.fecha_ultima_visita) m.push('Sin visita técnica');
  if (Number(x.anio_construccion_aprox) >= ANIO_NUEVAS) m.push(`Construcción ${ANIO_NUEVAS}`);
  return m;
}

/** Inmuebles pendientes de visita, con la vista del rol campo. `zona` es opcional. */
export function visitasPendientes(datos, { zona, registradas = [] } = {}) {
  const ya = new Map(registradas.map((v) => [v.id_inmueble, v]));
  return datos.inmuebles
    .filter((x) => (!zona || normalizarTexto(x.id_zona) === normalizarTexto(zona)) && motivosPendiente(x).length)
    .sort((a, b) => b.puntaje - a.puntaje)
    .map((x) => ({
      ...inmuebleCampo(x),
      motivos: motivosPendiente(x),
      visita_registrada: ya.has(x.id_inmueble) ? resumenVisita(ya.get(x.id_inmueble)) : null,
    }));
}

function resumenVisita({ id_visita, fecha, fotoId }) {
  return { id_visita, fecha, estado: ESTADO_REVISION, ...(fotoId && { fotoId }) };
}

// ---------------- Almacenamiento (JSON en disco, escrituras en cola) ----------------

let cola = Promise.resolve();

export async function leerVisitas() {
  try {
    const j = JSON.parse(await fs.readFile(ARCHIVO_VISITAS, 'utf8'));
    return Array.isArray(j) ? j : [];
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

/** Valida el cuerpo de POST /api/visitas. Lanza 400 con un mensaje claro. */
export function validarVisita(body, datos) {
  const errores = [];
  const b = body && typeof body === 'object' ? body : {};
  const id = String(b.id_inmueble ?? '').trim().toUpperCase();
  const x = id ? datos.inmuebles.find((i) => i.id_inmueble.toUpperCase() === id) : null;
  if (!id) errores.push('Falta id_inmueble.');
  else if (!x) errores.push(`No existe el inmueble ${id}.`);
  if (!ESTADOS.includes(b.estado_estructural)) errores.push(`estado_estructural debe ser uno de: ${ESTADOS.join(', ')}.`);
  if (!MATERIALES.includes(b.material)) errores.push(`material debe ser uno de: ${MATERIALES.join(', ')}.`);
  if (typeof b.tiene_muro !== 'boolean') errores.push('tiene_muro debe ser true o false.');
  if (typeof b.requiere_reubicacion !== 'boolean') errores.push('requiere_reubicacion debe ser true o false.');
  if (b.observaciones !== undefined && b.observaciones !== null && typeof b.observaciones !== 'string') errores.push('observaciones debe ser texto.');
  if (typeof b.observaciones === 'string' && b.observaciones.length > 1000) errores.push('observaciones admite hasta 1000 caracteres.');
  if (errores.length) throw new ErrorHttp(400, errores.join(' '));
  return {
    id_inmueble: x.id_inmueble, id_zona: x.id_zona, barrio: x.barrio,
    estado_estructural: b.estado_estructural, material: b.material, tiene_muro: b.tiene_muro,
    observaciones: (b.observaciones ?? '').trim(), requiere_reubicacion: b.requiere_reubicacion,
  };
}

/** Agrega una visita al archivo. Devuelve la visita guardada. */
export function guardarVisita(visita, rol) {
  const tarea = cola.then(async () => {
    const todas = await leerVisitas();
    const v = {
      id_visita: `VIS-${String(todas.length + 1).padStart(5, '0')}`,
      fecha: new Date().toISOString(),
      registrada_por: rol,
      ...visita,
      estado: ESTADO_REVISION,
      estado_texto: TEXTO_REVISION,
    };
    todas.push(v);
    await fs.mkdir(path.dirname(ARCHIVO_VISITAS), { recursive: true });
    const tmp = `${ARCHIVO_VISITAS}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(todas, null, 2) + '\n', 'utf8');
    await fs.rename(tmp, ARCHIVO_VISITAS);
    return v;
  });
  cola = tarea.catch(() => {});
  return tarea;
}
