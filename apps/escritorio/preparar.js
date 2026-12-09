import { execFileSync } from 'node:child_process';
import { chmod, copyFile, cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const app = import.meta.dirname;
const raiz = path.resolve(app, '../..');
const recursos = path.join(app, '.empaque');
const servidor = path.join(recursos, 'servidor');
const npm = (...argumentos) => execFileSync(process.execPath, [process.env.npm_execpath, ...argumentos], { stdio: 'inherit', cwd: app });

// --configLoader native: Vite lee la configuración sin empaquetarla (funciona también con node_modules enlazados).
npm('--prefix', path.join(raiz, 'web'), 'run', 'build', '--', '--configLoader', 'native');
await mkdir(servidor, { recursive: true });
await Promise.all(['server', 'web/dist'].map((archivo) => cp(path.join(raiz, archivo), path.join(servidor, archivo), { recursive: true })));
const archivos = execFileSync('git', ['ls-files', '-z', '--', 'data/sample', 'data/kb', 'territorios'], { cwd: raiz, encoding: 'utf8' }).split('\0').filter(Boolean);
for (const archivo of [...archivos, 'package.json', 'package-lock.json', 'scripts/crear-admin.js', 'scripts/modelos-qvac.js']) {
  const destino = path.join(servidor, archivo);
  await mkdir(path.dirname(destino), { recursive: true });
  await copyFile(path.join(raiz, archivo), destino);
}
const node = path.join(servidor, process.platform === 'win32' ? 'node.exe' : 'node');
await copyFile(process.execPath, node);
if (process.platform !== 'win32') await chmod(node, 0o755);
await sharp(path.join(raiz, 'web/public/favicon.svg'), { density: 1152 }).resize(512, 512).png().toFile(path.join(recursos, 'icono.png'));
npm('--prefix', servidor, 'ci', '--omit=dev', '--no-audit', '--no-fund');
