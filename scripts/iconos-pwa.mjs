// Genera los PNG de la PWA (192, 512, maskable y apple-touch) a partir de web/public/favicon.svg con el Chrome del equipo.
// Uso: node scripts/iconos-pwa.mjs   (requiere las dependencias de pruebas/)
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';
const raiz = fileURLToPath(new URL('..', import.meta.url));
// Playwright viene de las dependencias de pruebas/ (npm --prefix pruebas ci); PRUEBAS_DIR permite usar otra copia.
const { chromium } = createRequire(path.join(process.env.PRUEBAS_DIR || path.join(raiz, 'pruebas'), 'package.json'))('playwright');
const svg = fs.readFileSync(`${raiz}/web/public/favicon.svg`, 'utf8');
// Versión sin esquinas redondeadas: el sistema aplica su propia máscara.
const cuadrado = svg.replace(/rx="8"/, 'rx="0"');
const pagina = (lado, inner, escala) => `<html><body style="margin:0;background:#0a1628">
<div style="width:${lado}px;height:${lado}px;display:grid;place-items:center;background:#0a1628">
<div style="width:${lado * escala}px;height:${lado * escala}px">${inner.replace('<svg ', '<svg width="100%" height="100%" ')}</div></div></body></html>`;
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
for (const [nombre, lado, inner, escala] of [
  ['icon-192.png', 192, cuadrado, 1], ['icon-512.png', 512, cuadrado, 1],
  ['icon-maskable-512.png', 512, cuadrado, 0.72], // zona segura: el 80 % central
  ['apple-touch-icon.png', 180, cuadrado, 1],
]) {
  await p.setViewportSize({ width: lado, height: lado });
  await p.setContent(pagina(lado, inner, escala));
  await p.screenshot({ path: `${raiz}/web/public/${nombre}`, clip: { x: 0, y: 0, width: lado, height: lado } });
  console.log(nombre);
}
await b.close();
