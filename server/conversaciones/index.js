// Historial de conversaciones del Asistente, por usuario. SQLite local (node:sqlite), archivo
// data/conversaciones/conversaciones.db (fuera de git). Variable: CONV_DB.
//
// Dueño de una conversación:
//   · con sesión → el usuario (u:<id>);
//   · en modo demo sin sesión → el rol elegido (demo:<rol>);
//   · ciudadanía sin sesión y fuera de demo → no se guarda en el servidor (401): la app guarda en el navegador.
// Además cada conversación queda atada al rol de datos con que se creó: si a alguien le cambian el rol, no vuelve
// a ver respuestas con datos que su rol nuevo no puede ver (Ley 1581 de 2012).
// El CSRF y el origen de las mutaciones los revisa server/auth antes de llegar aquí.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crearRouter, json, leerBody, ErrorHttp } from '../api/http.js';
import { exigir } from '../api/permisos.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const CONV_POR_DEFECTO = path.join(ROOT, 'data/conversaciones/conversaciones.db');

export const LIMITES = { titulo: 120, mensajes: 200, paneles: 12, porDueno: 300, cuerpo: 1024 * 1024 };
const ROLES = new Set(['funcionario', 'campo', 'publico']);
const RE_ID = /^[0-9a-f-]{36}$/;

const ESQUEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS conversaciones (
  id TEXT PRIMARY KEY,
  dueno TEXT NOT NULL,
  rol TEXT NOT NULL,
  titulo TEXT NOT NULL,
  fijada INTEGER NOT NULL DEFAULT 0,
  mensajes TEXT NOT NULL DEFAULT '[]',
  paneles TEXT NOT NULL DEFAULT '[]',
  creada_en TEXT NOT NULL,
  actualizada_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS conv_dueno ON conversaciones(dueno, rol, actualizada_en);
`;

/** Quién es el dueño de las conversaciones en esta petición, o null si no se guardan en el servidor. */
export function duenoDe(ctx, demo) {
  if (ctx.usuario) return `u:${ctx.usuario.id}`;
  if (demo && ROLES.has(ctx.rol)) return `demo:${ctx.rol}`;
  return null;
}

function limpiarTitulo(t) {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, LIMITES.titulo);
  return s;
}
function lista(v, max, nombre) {
  if (v == null) return null;
  if (!Array.isArray(v)) throw new ErrorHttp(400, `"${nombre}" debe ser una lista.`);
  return v.slice(-max);
}
// Paneles abiertos: solo { id, params } con valores simples.
function panelesValidos(v) {
  const l = lista(v, LIMITES.paneles, 'paneles');
  if (!l) return null;
  return l.filter((p) => p && typeof p.id === 'string' && /^[\w-]{1,40}$/.test(p.id)).map((p) => {
    const params = {};
    for (const [k, x] of Object.entries(p.params ?? {})) if (/^[\w-]{1,30}$/.test(k) && ['string', 'number', 'boolean'].includes(typeof x)) params[k] = typeof x === 'string' ? x.slice(0, 80) : x;
    return { id: p.id, params };
  });
}

export function crearConversaciones({ archivo = process.env.CONV_DB || CONV_POR_DEFECTO, demo = false } = {}) {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const db = new DatabaseSync(archivo);
  db.exec(ESQUEMA);
  const iso = () => new Date().toISOString();
  const q = {
    lista: db.prepare(`SELECT id, titulo, fijada, creada_en, actualizada_en, json_array_length(mensajes) AS n_mensajes
      FROM conversaciones WHERE dueno = ? AND rol = ? ORDER BY fijada DESC, actualizada_en DESC`),
    una: db.prepare(`SELECT * FROM conversaciones WHERE id = ? AND dueno = ? AND rol = ?`),
    contar: db.prepare(`SELECT COUNT(*) AS n FROM conversaciones WHERE dueno = ?`),
    insertar: db.prepare(`INSERT INTO conversaciones (id, dueno, rol, titulo, fijada, mensajes, paneles, creada_en, actualizada_en) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`),
    borrar: db.prepare(`DELETE FROM conversaciones WHERE id = ? AND dueno = ? AND rol = ?`),
  };
  const salida = (f) => f && ({
    id: f.id, titulo: f.titulo, fijada: !!f.fijada, creada_en: f.creada_en, actualizada_en: f.actualizada_en,
    ...(f.mensajes != null ? { mensajes: JSON.parse(f.mensajes), paneles: JSON.parse(f.paneles) } : { n_mensajes: f.n_mensajes }),
  });

  const r = crearRouter();
  const quien = (ctx) => {
    exigir(ctx, 'conversaciones');
    const d = duenoDe(ctx, demo);
    if (!d) throw new ErrorHttp(401, 'Inicie sesión para guardar sus conversaciones en el servidor.');
    return d;
  };
  const buscar = (ctx, d) => {
    if (!RE_ID.test(ctx.params.id)) throw new ErrorHttp(404, 'No existe esa conversación.');
    const f = q.una.get(ctx.params.id, d, ctx.rol);
    if (!f) throw new ErrorHttp(404, 'No existe esa conversación.');
    return f;
  };

  r.get('/api/conversaciones', (ctx) => q.lista.all(quien(ctx), ctx.rol).map(salida));

  r.post('/api/conversaciones', async (ctx) => {
    const d = quien(ctx);
    const b = await leerBody(ctx.req, LIMITES.cuerpo);
    if (q.contar.get(d).n >= LIMITES.porDueno) throw new ErrorHttp(409, `Llegó al máximo de ${LIMITES.porDueno} conversaciones. Borre algunas para crear otra.`);
    const id = randomUUID(), ahora = iso();
    const mensajes = lista(b.mensajes, LIMITES.mensajes, 'mensajes') ?? [];
    const paneles = panelesValidos(b.paneles) ?? [];
    q.insertar.run(id, d, ctx.rol, limpiarTitulo(b.titulo) || 'Nueva conversación', JSON.stringify(mensajes), JSON.stringify(paneles), ahora, ahora);
    ctx.res.statusCode = 201;
    return salida(q.una.get(id, d, ctx.rol));
  });

  r.get('/api/conversaciones/:id', (ctx) => salida(buscar(ctx, quien(ctx))));

  r.patch('/api/conversaciones/:id', async (ctx) => {
    const d = quien(ctx);
    const f = buscar(ctx, d);
    const b = await leerBody(ctx.req, LIMITES.cuerpo);
    const sets = [], vals = [];
    if (b.titulo != null) {
      const t = limpiarTitulo(b.titulo);
      if (!t) throw new ErrorHttp(400, 'El nombre no puede quedar vacío.');
      sets.push('titulo = ?'); vals.push(t);
    }
    if (b.fijada != null) { sets.push('fijada = ?'); vals.push(b.fijada ? 1 : 0); }
    const mensajes = lista(b.mensajes, LIMITES.mensajes, 'mensajes');
    if (mensajes) { sets.push('mensajes = ?'); vals.push(JSON.stringify(mensajes)); }
    const paneles = panelesValidos(b.paneles);
    if (paneles) { sets.push('paneles = ?'); vals.push(JSON.stringify(paneles)); }
    if (!sets.length) return salida(f);
    // Fijar o renombrar no la sube en la lista: solo cambia de fecha cuando cambian sus mensajes.
    if (mensajes) { sets.push('actualizada_en = ?'); vals.push(iso()); }
    db.prepare(`UPDATE conversaciones SET ${sets.join(', ')} WHERE id = ? AND dueno = ? AND rol = ?`).run(...vals, f.id, d, ctx.rol);
    return salida(q.una.get(f.id, d, ctx.rol));
  });

  r.delete('/api/conversaciones/:id', (ctx) => {
    const d = quien(ctx);
    const f = buscar(ctx, d);
    q.borrar.run(f.id, d, ctx.rol);
    return { ok: true };
  });

  /** Responde (y devuelve true) si la ruta es de conversaciones. */
  async function manejar(req, res, url, ctx) {
    const m = r.buscar(req.method, url.pathname);
    if (!m) return false;
    if (m.metodoNoPermitido) { json(res, { error: `Método ${req.method} no permitido en ${url.pathname}` }, 405); return true; }
    const out = await m.fn({ ...ctx, req, res, url, params: m.params });
    if (out !== undefined && !res.headersSent) json(res, out, res.statusCode || 200);
    return true;
  }

  return { manejar, cerrar: () => db.close() };
}
