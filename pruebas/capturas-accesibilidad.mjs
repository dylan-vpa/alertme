// Capturas de la landing con ajustes de accesibilidad a 1440 y 375 px (uso: node pruebas/capturas-accesibilidad.mjs http://localhost:4321 carpeta).
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_DESDE || import.meta.url);
const { chromium } = require('@playwright/test');
const [base = 'http://localhost:4321', dir = '.'] = process.argv.slice(2);
const MODOS = { normal: {}, 'texto-muy-grande': { texto: 'muy-grande' }, 'alto-contraste': { contraste: true } };
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
for (const [modo, prefs] of Object.entries(MODOS)) {
  for (const w of [1440, 375]) {
    const p = await b.newPage({ viewport: { width: w, height: w === 375 ? 812 : 900 } });
    await p.addInitScript((a) => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', '1'); localStorage.setItem('accesibilidad', JSON.stringify(a)); localStorage.setItem('tema', 'claro'); } }, prefs);
    await p.goto(base + '/', { waitUntil: 'networkidle' });
    await p.waitForTimeout(1500);
    await p.screenshot({ path: `${dir}/a11y-${w}-${modo}-hero.png` });
    for (let y = 0; y < await p.evaluate(() => document.body.scrollHeight); y += 500) { await p.evaluate((v) => scrollTo(0, v), y); await p.waitForTimeout(40); }
    await p.locator('#accesibilidad').scrollIntoViewIfNeeded(); await p.waitForTimeout(600);
    await p.locator('#accesibilidad').screenshot({ path: `${dir}/a11y-${w}-${modo}-seccion.png` });
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
    await p.getByRole('banner').getByRole('button', { name: /Accesibilidad/ }).click(); await p.waitForTimeout(300);
    await p.screenshot({ path: `${dir}/a11y-${w}-${modo}-menu.png` });
    await p.keyboard.press('Escape');
    await p.screenshot({ path: `${dir}/a11y-${w}-${modo}-completa.png`, fullPage: true });
    await p.close();
  }
}
await b.close();
console.log('ok');
