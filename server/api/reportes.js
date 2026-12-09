// Reportes ciudadanos de situaciones de riesgo (landing pública). Anónimos: no se pide nombre, teléfono ni
// dirección exacta (Ley 1581 de 2012). Si la descripción trae números largos o correos, se ocultan antes de guardar.
// Se guardan en data/reportes/reportes.json (fuera de git) como «recibidos» para que el equipo de prevención los revise.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ErrorHttp } from './http.js';
import { agregar, normalizarTexto } from './privacidad.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const ARCHIVO_REPORTES = () => process.env.REPORTES_ARCHIVO || path.join(ROOT, 'data/reportes/reportes.json');

export const TIPOS_REPORTE = {
  arroyo_tapado: 'Arroyo o canal tapado con basura',
  agua_represada: 'Agua represada o calle que se inunda',
  grieta: 'Grietas en el terreno o en muros',
  ladera: 'Tierra o piedras que se desprenden de una ladera',
  arbol: 'Árbol o poste inclinado',
  quema: 'Quema de basura o maleza',
  otro: 'Otra situación de riesgo',
};
export const MAX_DESCRIPCION = 400;
const ESTADO = 'recibido';
const ESTADO_TEXTO = 'Recibido: pendiente de revisión por el equipo de prevención';

/** Oculta lo que parezca un teléfono, una cédula o un correo. */
export function limpiarDescripcion(t) {
  return String(t ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_DESCRIPCION)
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[correo omitido]')
    .replace(/\+?\d[\d\s.-]{5,}\d/g, '[número omitido]');
}

export function validarReporte(body, datos) {
  const { barrio, tipo, descripcion } = body || {};
  const errores = [];
  const b = agregar(datos, 'barrio').find((x) => normalizarTexto(x.clave) === normalizarTexto(barrio));
  if (!b) errores.push('Elija un barrio del territorio.');
  if (!Object.hasOwn(TIPOS_REPORTE, tipo)) errores.push('Elija qué está pasando.');
  if (String(descripcion ?? '').length > MAX_DESCRIPCION) errores.push(`La descripción admite hasta ${MAX_DESCRIPCION} caracteres.`);
  if (errores.length) throw new ErrorHttp(400, errores.join(' '));
  return { barrio: b.clave, localidad: b.localidad, tipo, tipo_texto: TIPOS_REPORTE[tipo], descripcion: limpiarDescripcion(descripcion) };
}

export async function leerReportes() {
  try { return JSON.parse(await fs.readFile(ARCHIVO_REPORTES(), 'utf8')); } catch { return []; }
}

let cola = Promise.resolve();
export function guardarReporte(r) {
  const tarea = cola.then(async () => {
    const todos = await leerReportes();
    const anio = new Date().getFullYear();
    const g = { radicado: `TP-${anio}-${String(todos.length + 1).padStart(5, '0')}`, fecha: new Date().toISOString(), ...r, estado: ESTADO, estado_texto: ESTADO_TEXTO };
    todos.push(g);
    const f = ARCHIVO_REPORTES();
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(`${f}.tmp`, JSON.stringify(todos, null, 2) + '\n', 'utf8');
    await fs.rename(`${f}.tmp`, f);
    return g;
  });
  cola = tarea.catch(() => {});
  return tarea;
}

/** Conteo por barrio y tipo (lo puede ver cualquiera: sin texto libre). */
export function resumenReportes(lista) {
  const m = new Map();
  for (const r of lista) {
    const k = r.barrio;
    if (!m.has(k)) m.set(k, { barrio: k, total: 0, por_tipo: {} });
    const g = m.get(k); g.total++; g.por_tipo[r.tipo] = (g.por_tipo[r.tipo] || 0) + 1;
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}
