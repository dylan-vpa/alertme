// Genera el instalador de Windows (NSIS) y un .zip con la app lista para usar.
// Con Control inteligente de aplicaciones (Smart App Control) activo, Windows no deja ejecutar el instalador
// recién creado y sin firma, y electron-builder lo necesita para extraer el desinstalador («spawn UNKNOWN»).
// En ese caso se deja el .zip y se avisa: el instalador se genera en GitHub Actions (.github/workflows/escritorio.yml).
import { readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { build, Platform } from 'electron-builder';

const dist = path.join(import.meta.dirname, 'dist');
if (process.platform !== 'win32') {
  await build({ publish: 'never' });
} else {
  try {
    await build({ targets: Platform.WINDOWS.createTarget(['nsis', 'zip']), publish: 'never' });
  } catch (error) {
    if (!/spawn UNKNOWN/.test(String(error?.message))) throw error;
    // El .exe que quedó es un instalador a medias (sin el paquete de la app): se borra para no confundirlo.
    for (const archivo of await readdir(dist))
      if (/\.(exe|7z)$/.test(archivo)) await rm(path.join(dist, archivo), { force: true });
    console.warn('\nWindows no dejó ejecutar el instalador sin firma (Control inteligente de aplicaciones).');
    console.warn('Se genera el .zip con la app; el instalador .exe lo compila GitHub Actions (workflow escritorio.yml).\n');
    await build({ targets: Platform.WINDOWS.createTarget(['zip']), prepackaged: path.join(dist, 'win-unpacked'), publish: 'never' });
  }
}
