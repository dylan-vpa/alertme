// Pruebas de Territorio Previene (API del contrato + recorrido de la demo en el navegador).
//
// Por defecto levanta su propia instancia en el puerto 4330 con IA=off: las respuestas de IA salen de la
// plantilla del servidor (origen "plantilla"), así que la suite no depende de que QVAC responda rápido.
// Arranca con DEMO=1: las pruebas cambian de rol con la cabecera X-Rol, sin login (ver server/auth).
// Nunca toca el servidor del integrador en :4321, salvo el proyecto `qvac-real`, que solo le hace lecturas.
//
//   npm run test:e2e            (desde la raíz)  → API + navegador a 1440 y 800 px
//   npm --prefix pruebas run test:qvac          → prueba aparte con QVAC real (TP_QVAC_URL, por defecto :4321)
import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.TP_PORT || 4330);
// Base de usuarios propia de cada corrida (los workers heredan la variable del proceso principal). El servidor crea
// el admin inicial de prueba desde ADMIN_USUARIO/ADMIN_CLAVE (valores ficticios, ver utiles.ts → ADMIN).
process.env.TP_AUTH_DB ||= path.join(os.tmpdir(), `tp-e2e-auth-${PORT}-${Date.now()}.db`);
export const BASE = process.env.TP_URL || `http://localhost:${PORT}`;
const QVAC = process.env.TP_QVAC_URL || 'http://localhost:4321';
const navegador = { channel: process.env.TP_CANAL || 'chrome', locale: 'es-CO' };

export default defineConfig({
  testDir: '.',
  outputDir: 'resultados',
  timeout: 60_000,
  globalTimeout: 20 * 60_000, // si algo se cuelga, la corrida termina igual
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: [['list'], ['html', { outputFolder: 'reporte', open: 'never' }], ['json', { outputFile: 'resultados/resultado.json' }]],
  use: { baseURL: BASE, trace: 'retain-on-failure', screenshot: 'only-on-failure', ...navegador },
  globalSetup: './global-setup.ts',
  projects: [
    { name: 'api', testMatch: /api\/.*\.spec\.ts/ },
    { name: 'escritorio-1440', testMatch: /e2e\/.*\.spec\.ts/, use: { viewport: { width: 1440, height: 900 } } },
    { name: 'compacto-800', testMatch: /e2e\/.*\.spec\.ts/, use: { viewport: { width: 800, height: 900 } } },
    { name: 'qvac-real', testMatch: /qvac\/.*\.spec\.ts/, timeout: 240_000, use: { baseURL: QVAC, viewport: { width: 1440, height: 900 } } },
  ],
  // Sin servidor propio si se pasa TP_URL o si solo corre la prueba con QVAC real (usa el del integrador).
  webServer: process.env.TP_URL || process.argv.some((a) => a.includes('qvac-real')) ? undefined : {
    command: 'node server/index.js',
    cwd: '..',
    env: { PORT: String(PORT), IA: 'off', DEMO: '1', AUTH_DB: process.env.TP_AUTH_DB, ADMIN_USUARIO: 'qa-admin', ADMIN_NOMBRE: 'Admin de pruebas', ADMIN_CLAVE: 'clave-temporal-e2e-0001', NOTIF_PROVEEDOR: 'zommia', NOTIF_MODO: 'simulado', ZOMMIA_API_KEY: 'clave-ficticia-de-prueba-123' }, // nunca envío real
    url: `${BASE}/api/estado`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
