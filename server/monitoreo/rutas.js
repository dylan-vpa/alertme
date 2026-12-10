// Rutas del ciclo de monitoreo, la búsqueda de predios por dirección y el plan territorial.
//   GET  /api/monitoreo           → último ciclo (pasos, alertas y avisos)            · Prevención
//   POST /api/monitoreo/ciclo     → corre el ciclo ahora                              · Prevención
//   GET  /api/predios?direccion=  → predios de esa dirección (tarjeta del predio)     · Prevención y Campo
//   GET  /api/plan/territorial    → proyección y plan de acción por zona              · Prevención y Campo
import fs from 'node:fs/promises';
import path from 'node:path';
import { ErrorHttp } from '../api/http.js';
import { exigir } from '../api/permisos.js';
import { normalizarDireccion } from '../api/direcciones.js';
import { cargarTerritorio, parseCsv } from '../datos/index.js';
import { planTerritorial } from '../datos/territorial.js';
import { correrCiclo, ultimoCiclo } from './ciclo.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MAX_PREDIOS = 12;
let direcciones = null;

/** id_inmueble → dirección aproximada, leída del archivo del territorio (queda en el servidor). */
async function cargarDirecciones() {
  if (direcciones) return direcciones;
  const terr = await cargarTerritorio();
  const f = path.join(path.resolve(ROOT, terr.datos.directorio), terr.datos.archivos.inmuebles);
  direcciones = new Map(parseCsv(await fs.readFile(f, 'utf8')).map((r) => [r.id_inmueble, r.direccion_aprox ?? '']));
  return direcciones;
}

/** Predios de una dirección: exacta primero; si no, la misma vía y cruce; si no, la misma vía cerca del cruce. */
export function buscarPredios(datos, mapa, entrada) {
  const d = normalizarDireccion(entrada);
  if (!d) return { direccion: null, coincidencia: 'no_entendida', predios: [], mensaje: 'Escriba la dirección así: Calle 60 # 28-12.' };
  const filas = [];
  for (const x of datos.inmuebles) {
    const e = normalizarDireccion(mapa.get(x.id_inmueble));
    if (!e || e.tipo !== d.tipo || e.numero !== d.numero) continue;
    const exacta = d.cruce && e.cruce === d.cruce && (!d.placa || e.placa === d.placa);
    const distancia = d.cruce && e.cruce ? Math.abs(parseInt(e.cruce, 10) - parseInt(d.cruce, 10)) : 99;
    filas.push({ x, e, exacta, distancia, placa: Math.abs(parseInt(e.placa ?? '0', 10) - parseInt(d.placa ?? '0', 10)) });
  }
  const exactas = filas.filter((f) => f.exacta);
  const elegidas = (exactas.length ? exactas : filas.filter((f) => f.distancia <= 3))
    .sort((a, b) => Number(b.exacta) - Number(a.exacta) || a.distancia - b.distancia || a.placa - b.placa).slice(0, MAX_PREDIOS);
  const coincidencia = exactas.length ? 'exacta' : elegidas.length ? 'cercana' : 'sin_coincidencia';
  return {
    direccion: d.texto, coincidencia,
    mensaje: coincidencia === 'exacta' ? null : coincidencia === 'cercana' ? `No hay un predio en ${d.texto}; estos son los más cercanos sobre la misma vía.` : `No hay predios registrados sobre la ${d.texto.split(' #')[0]}.`,
    predios: elegidas.map(({ x, e }) => ({
      id_inmueble: x.id_inmueble, direccion: e.texto, barrio: x.barrio, localidad: x.localidad, id_zona: x.id_zona, tipo_amenaza: x.tipo_amenaza,
      nivel: x.nivel, puntaje: x.puntaje, medida: x.medida, num_personas: x.num_personas, num_hogares: x.num_hogares ?? null,
    })),
  };
}

const prevencionOCampo = (ctx) => {
  if (ctx.rol !== 'funcionario' && ctx.rol !== 'campo') throw new ErrorHttp(403, 'Solo los equipos de Prevención y Campo pueden consultar predios (Ley 1581 de 2012).');
};

export function rutasMonitoreo(r, datos, { env = process.env, fetchImpl, almacen } = {}) {
  r.get('/api/monitoreo', (ctx) => {
    exigir(ctx, 'notificaciones');
    ctx.res.setHeader('Cache-Control', 'no-store');
    return ultimoCiclo(datos);
  });
  r.post('/api/monitoreo/ciclo', async (ctx) => {
    exigir(ctx, 'notificaciones');
    const ciclo = await correrCiclo(datos, { env, fetchImpl, db: almacen, origen: 'manual', quien: ctx.req.usuario?.usuario ?? null });
    return { ...ultimoCiclo(datos), ultimo: ciclo };
  });
  r.get('/api/predios', async (ctx) => {
    prevencionOCampo(ctx);
    const q = ctx.url.searchParams.get('direccion') ?? '';
    if (!q.trim()) throw new ErrorHttp(400, 'Indique una dirección.');
    return buscarPredios(datos, await cargarDirecciones(), q.slice(0, 160));
  });
  let plan = null;
  r.get('/api/plan/territorial', (ctx) => {
    prevencionOCampo(ctx);
    plan ??= planTerritorial(datos);
    return plan;
  });
}
