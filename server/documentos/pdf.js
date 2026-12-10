// HTML → PDF con el navegador que ya tiene el equipo (Chrome, Edge o Chromium, sin ventana).
// No se instala nada ni sale nada a internet: el HTML va a una carpeta temporal y se borra al terminar.
// PDF_NAVEGADOR=/ruta/al/ejecutable fuerza uno. Sin navegador, la web abre el diálogo de impresión con el mismo diseño.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function candidatos(env) {
  const win = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)
    .flatMap((b) => [path.join(b, 'Google/Chrome/Application/chrome.exe'), path.join(b, 'Microsoft/Edge/Application/msedge.exe'), path.join(b, 'Chromium/Application/chrome.exe')]);
  const mac = ['Google Chrome', 'Microsoft Edge', 'Chromium'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`);
  const linux = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].flatMap((n) => [`/usr/bin/${n}`, `/snap/bin/${n}`]);
  return [env.PDF_NAVEGADOR, ...(process.platform === 'win32' ? win : process.platform === 'darwin' ? mac : linux)].filter(Boolean);
}

/** Ruta del navegador o null. */
export function navegador(env = process.env) {
  return candidatos(env).find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) ?? null;
}

let cola = Promise.resolve();
const cache = new Map(); // clave → Buffer (planes: no cambian mientras no cambien los datos)

async function convertir(html, exe) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'alertme-pdf-'));
  try {
    const entrada = path.join(dir, 'documento.html'), salida = path.join(dir, 'documento.pdf');
    await fsp.writeFile(entrada, html, 'utf8');
    await new Promise((ok, mal) => {
      execFile(exe, ['--headless=new', '--disable-gpu', '--no-first-run', '--disable-extensions', '--no-pdf-header-footer',
        ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
        `--user-data-dir=${path.join(dir, 'perfil')}`, `--print-to-pdf=${salida}`, pathToFileURL(entrada).href],
      { timeout: 45_000, windowsHide: true }, (e) => (e ? mal(e) : ok()));
    });
    return await fsp.readFile(salida);
  } finally {
    fsp.rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 }).catch(() => {});
  }
}

/** Convierte el HTML a PDF. Devuelve null si el equipo no tiene navegador. Una conversión a la vez. */
export function aPdf(html, { env = process.env, clave = null } = {}) {
  const exe = navegador(env);
  if (!exe) return Promise.resolve(null);
  if (clave && cache.has(clave)) return Promise.resolve(cache.get(clave));
  const tarea = cola.then(() => convertir(html, exe));
  cola = tarea.catch(() => {});
  return tarea.then((buf) => { if (clave) { if (cache.size > 40) cache.clear(); cache.set(clave, buf); } return buf; });
}
