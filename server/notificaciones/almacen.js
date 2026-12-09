import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { ErrorHttp } from '../api/http.js';

const RUTA = path.resolve(import.meta.dirname, '../../data/notificaciones/bitacora.db');
const MINUTO = 60_000;

export function abrirBitacora(archivo = process.env.NOTIF_DB) {
  archivo ||= RUTA;
  if (archivo !== ':memory:') fs.mkdirSync(path.dirname(archivo), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(archivo);
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS avisos (
      id TEXT PRIMARY KEY, creado_ms INTEGER NOT NULL, aprobado_ms INTEGER, ficha TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS avisos_creados ON avisos(creado_ms);
    CREATE INDEX IF NOT EXISTS avisos_aprobados ON avisos(aprobado_ms);
    CREATE TABLE IF NOT EXISTS sms_entrantes (
      sid TEXT PRIMARY KEY, recibido TEXT NOT NULL, telefono TEXT NOT NULL
    );
  `);
  const buscar = db.prepare('SELECT ficha FROM avisos WHERE id = ?');
  const insertar = db.prepare('INSERT INTO avisos (id, creado_ms, ficha) VALUES (?, ?, ?)');
  const guardar = db.prepare('UPDATE avisos SET ficha = ? WHERE id = ?');
  const aprobar = db.prepare('UPDATE avisos SET ficha = ?, aprobado_ms = ? WHERE id = ?');
  const recientes = db.prepare('SELECT ficha FROM avisos ORDER BY creado_ms DESC, rowid DESC LIMIT 30');
  const seguimiento = db.prepare("SELECT ficha FROM avisos WHERE json_extract(ficha, '$.estado') = 'seguimiento'");
  const diario = db.prepare("SELECT COALESCE(SUM(json_extract(ficha, '$.reservados')), 0) AS n FROM avisos WHERE aprobado_ms >= ?");
  const recibidos = db.prepare('SELECT recibido, telefono FROM sms_entrantes ORDER BY rowid DESC LIMIT 30');
  const recibir = db.prepare('INSERT OR IGNORE INTO sms_entrantes VALUES (?, ?, ?)');
  const borradoresMinuto = db.prepare('SELECT COUNT(*) AS n FROM avisos WHERE creado_ms > ?');
  const aprobacionesMinuto = db.prepare('SELECT COUNT(*) AS n FROM avisos WHERE aprobado_ms > ?');

  function transaccion(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const resultado = fn();
      db.exec('COMMIT');
      return resultado;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function limitar(consulta, max, ahora, res) {
    if (consulta.get(ahora - MINUTO).n < max) return;
    res.setHeader('Retry-After', '60');
    throw new ErrorHttp(429, 'Se alcanzó el límite de operaciones. Intente de nuevo en un minuto.');
  }

  return {
    cerrar: () => db.close(),
    listar: () => recientes.all().map(({ ficha }) => JSON.parse(ficha)),
    seguimiento: () => seguimiento.all().map(({ ficha }) => JSON.parse(ficha)),
    disponibles: (ahora, limite) => {
      const dia = 24 * 60 * MINUTO;
      const desfase = 5 * 60 * MINUTO;
      const inicio = Math.floor((ahora - desfase) / dia) * dia + desfase;
      return Math.max(0, limite - diario.get(inicio).n);
    },
    recibidos: () => recibidos.all(),
    recibir: (sid, fecha, telefono) => recibir.run(sid, fecha, telefono),
    crear: (ficha, ahora, res) => transaccion(() => {
      limitar(borradoresMinuto, 15, ahora, res);
      insertar.run(ficha.id, ahora, JSON.stringify(ficha));
    }),
    cambiar: (id, res, actualizar, ahora) => transaccion(() => {
      const fila = buscar.get(id);
      if (!fila) throw new ErrorHttp(404, 'No se encontró el aviso.');
      const ficha = JSON.parse(fila.ficha);
      if (ficha.estado !== 'borrador') throw new ErrorHttp(409, 'Este aviso ya se tramitó.');
      if (ahora !== undefined) limitar(aprobacionesMinuto, 3, ahora, res);
      actualizar(ficha);
      if (ahora !== undefined) aprobar.run(JSON.stringify(ficha), ahora, id);
      else guardar.run(JSON.stringify(ficha), id);
      return ficha;
    }),
    guardar: (ficha) => guardar.run(JSON.stringify(ficha), ficha.id),
  };
}
