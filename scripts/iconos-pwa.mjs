// Genera todos los iconos a partir de web/public/favicon.svg con el Chrome del equipo: los PNG de la PWA
// (192, 512, maskable y apple-touch) y los del lanzador de Android (apps/movil). El del escritorio lo saca
// apps/escritorio/preparar.js del mismo SVG.
// Uso: node scripts/iconos-pwa.mjs   (requiere las dependencias de pruebas/)
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';
const raiz = fileURLToPath(new URL('..', import.meta.url));
// Playwright viene de las dependencias de pruebas/ (npm --prefix pruebas ci); PRUEBAS_DIR permite usar otra copia.
const { chromium } = createRequire(path.join(process.env.PRUEBAS_DIR || path.join(raiz, 'pruebas'), 'package.json'))('playwright');
const FONDO = '#ffffff';
const svg = fs.readFileSync(`${raiz}/web/public/favicon.svg`, 'utf8');
// Versión a sangre: sin esquinas redondeadas ni borde, porque el sistema aplica su propia máscara.
const cuadrado = svg.replace(/rx="15"/, 'rx="0"').replace(/<rect [^>]*stroke="#e2e8f0"[^>]*\/>/, '');
// Solo el dibujo, sin el fondo blanco: para el primer plano del icono adaptable de Android.
const dibujo = cuadrado.replace(/<rect [^>]*fill="#fff"\/>/, '');
const pagina = (lado, inner, escala, { fondo = FONDO, radio = '0' } = {}) => `<html><body style="margin:0;background:transparent">
<div style="width:${lado}px;height:${lado}px;display:grid;place-items:center;background:${fondo};border-radius:${radio};overflow:hidden">
<div style="width:${lado * escala}px;height:${lado * escala}px">${inner.replace('<svg ', '<svg width="100%" height="100%" ')}</div></div></body></html>`;
const res = `${raiz}/apps/movil/android/app/src/main/res`;
const trabajos = [
  [`${raiz}/web/public/icon-192.png`, 192, cuadrado, 1], [`${raiz}/web/public/icon-512.png`, 512, cuadrado, 1],
  [`${raiz}/web/public/icon-maskable-512.png`, 512, cuadrado, 0.8], // zona segura: el 80 % central
  [`${raiz}/web/public/apple-touch-icon.png`, 180, cuadrado, 1],
];
// Android: icono clásico (48 dp), redondo y primer plano del icono adaptable (108 dp, dibujo en los 72 dp centrales).
if (fs.existsSync(res)) for (const [dpi, f] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  trabajos.push([`${res}/mipmap-${dpi}/ic_launcher.png`, 48 * f, cuadrado, 1, { radio: '22%' }]);
  trabajos.push([`${res}/mipmap-${dpi}/ic_launcher_round.png`, 48 * f, cuadrado, 1, { radio: '50%' }]);
  trabajos.push([`${res}/mipmap-${dpi}/ic_launcher_foreground.png`, 108 * f, dibujo, 0.72, { fondo: 'transparent' }]);
}
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
for (const [archivo, lado, inner, escala, op] of trabajos) {
  await p.setViewportSize({ width: lado, height: lado });
  await p.setContent(pagina(lado, inner, escala, op));
  await p.screenshot({ path: archivo, clip: { x: 0, y: 0, width: lado, height: lado }, omitBackground: true });
  console.log(path.relative(raiz, archivo));
}
await b.close();
