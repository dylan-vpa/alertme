// Capturas de la landing en claro y oscuro a 1440 y 375 px (uso: node pruebas/capturas-tema.mjs http://localhost:4321 carpeta).
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_DESDE || import.meta.url);
const { chromium } = require('@playwright/test');
const [base = 'http://localhost:4321', dir = '.'] = process.argv.slice(2);
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
for (const tema of ['claro', 'oscuro']) {
  for (const w of [1440, 375]) {
    const p = await b.newPage({ viewport: { width: w, height: w === 375 ? 812 : 900 } });
    await p.addInitScript((t) => localStorage.setItem('tema', t), tema);
    await p.goto(base + '/', { waitUntil: 'networkidle' });
    await p.waitForTimeout(1500);
    await p.screenshot({ path: `${dir}/alertme-${w}-${tema}-hero.png` });
    await p.getByRole('tab', { name: 'Mi barrio' }).click();
    await p.locator('#top').getByRole('combobox', { name: 'Barrio' }).fill('Las Garzas');
    await p.keyboard.press('Enter');
    await p.locator('#resultado-titulo').waitFor();
    await p.getByLabel('Simular la lluvia más fuerte del mes').check();
    await p.waitForTimeout(1200);
    await p.locator('#resultado').screenshot({ path: `${dir}/alertme-${w}-${tema}-resultado.png` });
    // Pluviómetro a mitad y al final del recorrido.
    const top = await p.locator('#pluvio-t').evaluate((el) => el.closest('section').getBoundingClientRect().top + scrollY);
    const alto = await p.locator('#pluvio-t').evaluate((el) => el.closest('section').getBoundingClientRect().height);
    await p.evaluate((y) => scrollTo(0, y), top + alto * 0.2); await p.waitForTimeout(700);
    await p.screenshot({ path: `${dir}/alertme-${w}-${tema}-lluvia-1.png` });
    await p.evaluate((y) => scrollTo(0, y), top + alto * 0.5); await p.waitForTimeout(900);
    await p.screenshot({ path: `${dir}/alertme-${w}-${tema}-lluvia-2.png` });
    for (let y = 0; y < await p.evaluate(() => document.body.scrollHeight); y += 500) { await p.evaluate((v) => scrollTo(0, v), y); await p.waitForTimeout(50); }
    await p.waitForTimeout(600);
    await p.locator('footer').screenshot({ path: `${dir}/alertme-${w}-${tema}-footer.png` });
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
    await p.screenshot({ path: `${dir}/alertme-${w}-${tema}-completa.png`, fullPage: true });
    await p.close();
  }
}
await b.close();
console.log('ok');
