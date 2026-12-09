// Usuarios, sesiones y auditoría en SQLite local (node:sqlite). Archivo por defecto: data/auth/auth.db (fuera de git).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashClave, sha256, token } from './claves.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const DB_POR_DEFECTO = path.join(ROOT, 'data/auth/auth.db');
export const ROLES_USUARIO = ['admin', 'prevencion', 'campo'];

const ESQUEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('admin','prevencion','campo')),
  activo INTEGER NOT NULL DEFAULT 1,
  hash TEXT NOT NULL,
  debe_cambiar INTEGER NOT NULL DEFAULT 0,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL,
  ultimo_ingreso TEXT
);
CREATE TABLE IF NOT EXISTS sesiones (
  id TEXT PRIMARY KEY,               -- sha256 del token de la cookie (el token nunca se guarda)
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  creada_en INTEGER NOT NULL,
  expira_en INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sesiones_usuario ON sesiones(usuario_id);
CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha TEXT NOT NULL,
  actor TEXT,                        -- usuario que hizo la acción (null: consola o anónimo)
  accion TEXT NOT NULL,
  objetivo TEXT,
  detalle TEXT,
  ip TEXT
);
`;

const PUBLICO = 'id, usuario, nombre, rol, activo, debe_cambiar, creado_en, actualizado_en, ultimo_ingreso';
const limpio = (u) => u && { ...u, activo: !!u.activo, debe_cambiar: !!u.debe_cambiar };
export const normalizarUsuario = (s) => String(s ?? '').trim().toLowerCase();

export function abrirAlmacen(archivo = process.env.AUTH_DB || DB_POR_DEFECTO) {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const db = new DatabaseSync(archivo);
  db.exec(ESQUEMA);
  const iso = () => new Date().toISOString();

  const q = {
    porUsuario: db.prepare(`SELECT * FROM usuarios WHERE usuario = ?`),
    porId: db.prepare(`SELECT * FROM usuarios WHERE id = ?`),
    lista: db.prepare(`SELECT ${PUBLICO} FROM usuarios ORDER BY usuario`),
    insertar: db.prepare(`INSERT INTO usuarios (usuario, nombre, rol, hash, debe_cambiar, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?)`),
    adminsActivos: db.prepare(`SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'admin' AND activo = 1`),
    ingreso: db.prepare(`UPDATE usuarios SET ultimo_ingreso = ? WHERE id = ?`),
    sesionNueva: db.prepare(`INSERT INTO sesiones (id, usuario_id, csrf, creada_en, expira_en)
      SELECT ?, id, ?, ?, ? FROM usuarios WHERE id = ? AND activo = 1 AND (? IS NULL OR hash = ?)`),
    sesion: db.prepare(`SELECT * FROM sesiones WHERE id = ?`),
    sesionBorrar: db.prepare(`DELETE FROM sesiones WHERE id = ?`),
    sesionesDe: db.prepare(`DELETE FROM sesiones WHERE usuario_id = ?`),
    otrasSesionesDe: db.prepare(`DELETE FROM sesiones WHERE usuario_id = ? AND id <> ?`),
    vencidas: db.prepare(`DELETE FROM sesiones WHERE expira_en <= ?`),
    auditar: db.prepare(`INSERT INTO auditoria (fecha, actor, accion, objetivo, detalle, ip) VALUES (?, ?, ?, ?, ?, ?)`),
    auditoria: db.prepare(`SELECT * FROM auditoria ORDER BY id DESC LIMIT ?`),
  };

  return {
    db,
    cerrar: () => db.close(),
    buscar: (usuario) => q.porUsuario.get(normalizarUsuario(usuario)),
    porId: (id) => q.porId.get(Number(id)),
    publico: (u) => limpio(u && Object.fromEntries(PUBLICO.split(', ').map((k) => [k, u[k]]))),
    listar: () => q.lista.all().map(limpio),
    adminsActivos: () => q.adminsActivos.get().n,

    async crear({ usuario, nombre, rol, clave, debeCambiar = false }) {
      const u = normalizarUsuario(usuario);
      const r = q.insertar.run(u, String(nombre || u).trim(), rol, await hashClave(clave), debeCambiar ? 1 : 0, iso(), iso());
      return this.porId(r.lastInsertRowid);
    },
    /** Cambia solo los campos dados: nombre, rol, activo, clave (con debeCambiar). */
    async actualizar(id, cambios, { hashActual, sesionConservada } = {}) {
      const sets = [], vals = [];
      if (cambios.nombre != null) { sets.push('nombre = ?'); vals.push(String(cambios.nombre).trim()); }
      if (cambios.rol != null) { sets.push('rol = ?'); vals.push(cambios.rol); }
      if (cambios.activo != null) { sets.push('activo = ?'); vals.push(cambios.activo ? 1 : 0); }
      if (cambios.clave != null) { sets.push('hash = ?', 'debe_cambiar = ?'); vals.push(await hashClave(cambios.clave), cambios.debeCambiar ? 1 : 0); }
      if (!sets.length) return this.porId(id);
      sets.push('actualizado_en = ?'); vals.push(iso());
      const sql = `UPDATE usuarios SET ${sets.join(', ')} WHERE id = ?`;
      if (cambios.clave == null) {
        db.prepare(sql).run(...vals, Number(id));
        return this.porId(id);
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        const cambio = hashActual === undefined ? db.prepare(sql).run(...vals, Number(id))
          : db.prepare(`${sql} AND hash = ? AND activo = 1 AND EXISTS (
              SELECT 1 FROM sesiones WHERE id = ? AND usuario_id = usuarios.id
            )`).run(...vals, Number(id), hashActual, sesionConservada);
        if (cambio.changes) {
          if (sesionConservada) q.otrasSesionesDe.run(Number(id), sesionConservada);
          else q.sesionesDe.run(Number(id));
        }
        db.exec('COMMIT');
        if (!cambio.changes) return null;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      return this.porId(id);
    },
    marcarIngreso: (id) => q.ingreso.run(iso(), id),

    /** Crea una sesión y devuelve el token (va solo en la cookie) y el token CSRF. */
    abrirSesion(usuarioId, duracionMs, ahora = Date.now(), hash = null) {
      const t = token(), csrf = token(24);
      const r = q.sesionNueva.run(sha256(t), csrf, ahora, ahora + duracionMs, usuarioId, hash, hash);
      if (!r.changes) return null;
      return { token: t, csrf, expira_en: ahora + duracionMs };
    },
    sesion: (t) => (t ? q.sesion.get(sha256(t)) : undefined),
    cerrarSesion: (t) => t && q.sesionBorrar.run(sha256(t)),
    cerrarSesionesDe: (usuarioId) => q.sesionesDe.run(usuarioId),
    purgarVencidas: (ahora = Date.now()) => q.vencidas.run(ahora),

    auditar(actor, accion, objetivo = null, detalle = null, ip = null) {
      q.auditar.run(iso(), actor, accion, objetivo, detalle == null ? null : JSON.stringify(detalle), ip);
    },
    auditoria: (n = 200) => q.auditoria.all(Math.min(Math.max(Number(n) || 200, 1), 1000))
      .map((a) => ({ ...a, detalle: a.detalle ? JSON.parse(a.detalle) : null })),
  };
}
