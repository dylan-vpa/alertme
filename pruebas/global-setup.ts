// Si no existe la interfaz compilada (web/dist), la compila: el servidor solo sirve web/dist.
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';

export default function globalSetup() {
  const web = path.resolve(import.meta.dirname, '..', 'web');
  if (process.env.TP_RECOMPILAR === '1' || !existsSync(path.join(web, 'dist', 'index.html'))) {
    console.log('[pruebas] compilando la interfaz (web/dist)…');
    execSync('npm run build', { cwd: web, stdio: 'inherit' });
  }
}
