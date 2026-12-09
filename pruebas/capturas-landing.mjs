// Capturas de la landing a 1440, 800 y 375 px (uso: node pruebas/capturas-landing.mjs http://localhost:4321 carpeta).
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_DESDE || import.meta.url);
const { chromium } = require('@playwright/test');
const [base = 'http://localhost:4321', dir = '.'] = process.argv.slice(2);
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
for (const w of [1440, 800, 375]) {
  const p = await b.newPage({ viewport: { width: w, height: w === 375 ? 812 : 900 } });
  await p.goto(base + '/', { waitUntil: 'networkidle' });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${dir}/landing-${w}-hero.png` });
  // Dirección: se normaliza y, si el tramo tiene varios barrios, se pregunta cuál.
  await p.getByLabel('Dirección', { exact: true }).fill('cl 60 no 28 12');
  await p.keyboard.press('Enter');
  await p.getByText('¿Cuál es el suyo?').waitFor();
  await p.waitForTimeout(500);
  await p.locator('#top').screenshot({ path: `${dir}/landing-${w}-direccion.png`, clip: undefined });
  await p.getByRole('tab', { name: 'Mi barrio' }).click();
  await p.locator('input[role=combobox]').fill('villa pa');
  await p.keyboard.press('Enter');
  await p.locator('#resultado-titulo').waitFor();
  await p.waitForTimeout(900);
  await p.locator('#resultado').screenshot({ path: `${dir}/landing-${w}-resultado.png` });
  // Recorre la página para disparar las animaciones al entrar en vista, y vuelve arriba.
  for (let y = 0; y < await p.evaluate(() => document.body.scrollHeight); y += 400) { await p.mouse.wheel(0, 400); await p.waitForTimeout(60); }
  await p.waitForTimeout(700);
  await p.evaluate(() => window.scrollTo(0, 0));
  await p.screenshot({ path: `${dir}/landing-${w}-completa.png`, fullPage: true });
  await p.close();
}
// Alerta simulada (hora de más lluvia del mes) e inscripción simulada, a 1440 px.
{
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.goto(base + '/', { waitUntil: 'networkidle' });
  await p.getByRole('tab', { name: 'Mi barrio' }).click();
  await p.locator('input[role=combobox]').fill('Las Garzas');
  await p.keyboard.press('Enter');
  await p.locator('#resultado-titulo').waitFor();
  await p.getByLabel('Simular la lluvia más fuerte del mes').check();
  await p.getByText('En alerta').first().waitFor();
  await p.waitForTimeout(500);
  await p.locator('#resultado').screenshot({ path: `${dir}/landing-1440-alerta.png` });
  await p.getByRole('button', { name: /Recibir alertas/ }).click();
  await p.getByLabel('Celular').fill('300 123 4567');
  await p.getByRole('checkbox', { name: /Autorizo/ }).check();
  await p.getByRole('button', { name: 'Quiero recibir alertas' }).click();
  await p.getByText('Listo (simulación)').waitFor();
  await p.locator('#alertas').screenshot({ path: `${dir}/landing-1440-inscripcion.png` });
  // Boletín animado (cómo funciona), asistente y calculadora de preparación.
  await p.locator('#como-funciona').scrollIntoViewIfNeeded();
  await p.getByText('aviso de ejemplo').waitFor({ state: 'visible' });
  await p.waitForTimeout(4200);
  await p.locator('#como-funciona').screenshot({ path: `${dir}/landing-1440-boletin.png` });
  const qa = p.locator('#que-hago');
  await qa.scrollIntoViewIfNeeded();
  await qa.getByRole('button', { name: /^Inundación/ }).click();
  await qa.getByRole('button', { name: /^Está pasando ahora/ }).click();
  await qa.getByRole('button', { name: /^Sí/ }).click();
  await qa.getByText('Esto es lo que debe hacer').waitFor();
  await p.waitForTimeout(400);
  await qa.screenshot({ path: `${dir}/landing-1440-asistente.png` });
  const prep = p.locator('#preparacion');
  for (const t of ['Punto de encuentro', 'Mochila de emergencia', 'Números a mano']) await prep.getByText(t, { exact: true }).click();
  await p.waitForTimeout(600);
  await prep.screenshot({ path: `${dir}/landing-1440-preparacion.png` });
  await p.locator('#servicios').scrollIntoViewIfNeeded();
  await p.waitForTimeout(1200);
  await p.locator('#servicios').screenshot({ path: `${dir}/landing-1440-servicios.png` });
  const rep = p.locator('#reportar');
  await rep.getByLabel('¿En qué barrio?').selectOption('Loma Verde');
  await rep.getByLabel('Grietas en el terreno o en muros').check();
  await rep.getByLabel(/Cuéntenos más/).fill('Grieta nueva en la calle principal, cerca de la cancha.');
  await rep.getByRole('button', { name: 'Enviar reporte' }).click();
  await rep.getByText('Reporte recibido').waitFor();
  await rep.getByRole('button', { name: 'Consultar' }).click();
  await p.waitForTimeout(500);
  await rep.screenshot({ path: `${dir}/landing-1440-reportar.png` });
  await p.close();
}
await b.close();
console.log('ok');
