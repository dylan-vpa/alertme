// Capturas del Asistente (chat + mapa + paneles + historial) en claro y oscuro, a 1440 y 375 px.
// Uso: node pruebas/capturas-asistente.mjs http://localhost:4321 carpeta   (servidor con DEMO=1)
// Crea las conversaciones haciendo las preguntas sugeridas en el chat (respuestas reales del servidor).
import { createRequire } from 'node:module';
const require = createRequire(process.env.PW_DESDE || import.meta.url);
const { chromium } = require('@playwright/test');
const [base = 'http://localhost:4321', dir = '.'] = process.argv.slice(2);
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});

const PREGUNTAS = ['Muéstrame las zonas de inundación', '¿Cómo vamos con la meta?', '¿Qué pasa si llueve 47 mm?', 'Plan para San Isidro'];
const listo = (p) => p.getByRole('button', { name: /^Detener/ }).first().waitFor({ state: 'detached', timeout: 60_000 }).catch(() => {});

for (const tema of (process.env.TEMAS ?? 'claro,oscuro').split(',')) {
  for (const w of (process.env.ANCHOS ?? '1440,375').split(',').map(Number)) {
    const ctx = await b.newContext({ viewport: { width: w, height: w === 375 ? 812 : 900 }, colorScheme: tema === 'oscuro' ? 'dark' : 'light' });
    const p = await ctx.newPage();
    await p.addInitScript((t) => { localStorage.setItem('tema', t); localStorage.setItem('rol', 'funcionario'); }, tema);
    await p.goto(base + '/app/', { waitUntil: 'networkidle' });
    const campo = p.getByRole('textbox', { name: 'Mensaje para el asistente' });
    // Varias conversaciones en el historial (solo la primera pasada; las demás ya las ven en el servidor por rol).
    if (!process.env.SIN_SEMBRAR && tema === 'claro' && w === 1440) {
      for (const q of PREGUNTAS) {
        await p.getByRole('button', { name: 'Nueva conversación' }).first().click();
        await campo.fill(q); await campo.press('Enter');
        await p.waitForTimeout(800); await listo(p); await p.waitForTimeout(600);
      }
    } else {
      if (w === 375) { await p.getByRole('button', { name: 'Abrir barra lateral' }).click(); await p.waitForTimeout(300); }
      await p.getByRole('navigation', { name: 'Conversaciones' }).getByRole('button', { name: 'Plan para San Isidro', exact: true }).first().click();
      await p.waitForTimeout(1200);
    }
    // Chat con un panel abierto: el plan de la zona desde la tarjeta.
    await p.getByRole('button', { name: 'Abrir el plan de la zona' }).last().click();
    await p.waitForTimeout(2200);
    await p.screenshot({ path: `${dir}/asistente-${w}-${tema}-panel.png` });
    // Barra lateral con varias conversaciones.
    for (let i = 0; i < 3 && await p.locator('[data-paneles]').count(); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(400); }
    if (w === 375) { await p.getByRole('button', { name: 'Abrir barra lateral' }).click(); await p.waitForTimeout(500); }
    await p.screenshot({ path: `${dir}/asistente-${w}-${tema}-historial.png` });
    if (w === 375) await p.keyboard.press('Escape');
    // Paleta (Ctrl+K) y la vista amplia del mapa (solo escritorio).
    if (w === 1440) {
      await p.keyboard.press('Control+k'); await p.keyboard.type('plan ZI-06'); await p.waitForTimeout(300);
      await p.screenshot({ path: `${dir}/asistente-${w}-${tema}-paleta.png` });
      await p.keyboard.press('Enter'); await p.waitForTimeout(1800);
      await p.getByRole('button', { name: 'Abrir Mapa' }).click(); await p.waitForTimeout(1800);
      await p.screenshot({ path: `${dir}/asistente-${w}-${tema}-amplio.png` });
    }
    await ctx.close();
  }
}
await b.close();
console.log('Capturas en', dir);
