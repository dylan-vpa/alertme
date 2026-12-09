// Si no existe la interfaz compilada (web/dist), la compila: el servidor solo sirve web/dist.
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';

export default function globalSetup() {
  limpiarAuthViejas();
  const web = path.resolve(import.meta.dirname, '..', 'web');
  if (process.env.TP_RECOMPILAR === '1' || !existsSync(path.join(web, 'dist', 'index.html'))) {
    console.log('[pruebas] compilando la interfaz (web/dist)…');
    execSync('npm run build', { cwd: web, stdio: 'inherit' });
  }
}

// Borra las bases de usuarios de corridas anteriores (la actual, TP_AUTH_DB, se conserva).
import { readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
export function limpiarAuthViejas() {
  const actual = path.basename(process.env.TP_AUTH_DB || '');
  for (const f of readdirSync(os.tmpdir())) {
    if (/^tp-e2e-(auth|reportes)-/.test(f) && !f.startsWith(actual)) { try { rmSync(path.join(os.tmpdir(), f), { force: true }); } catch {} }
  }
}
