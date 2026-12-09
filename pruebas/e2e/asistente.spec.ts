// El Asistente como pantalla única: las vistas se abren como paneles sobre el mapa (desde las tarjetas del chat,
// los comandos «/», el encabezado o la paleta Ctrl/Cmd+K) y la barra lateral es el historial de conversaciones.
// Corre a 1440 y 800 px con DEMO=1 (cada rol tiene su propio historial en el servidor).
import { test, expect, type Page } from '@playwright/test';
import { PREGUNTAS } from '../utiles';

const entrada = (page: Page) => page.getByRole('textbox', { name: 'Mensaje para el asistente' });
const paneles = (page: Page) => page.locator('[data-paneles]');
const historial = (page: Page) => page.getByRole('navigation', { name: 'Conversaciones' });

async function abrir(page: Page) {
  await page.addInitScript(() => { try { if (!sessionStorage.getItem('tp-init')) { localStorage.setItem('rol', 'funcionario'); sessionStorage.setItem('tp-init', '1'); } } catch {} });
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/app/');
  await expect(page.getByRole('heading', { name: '¿Qué quiere revisar hoy?' })).toBeVisible();
}

async function preguntar(page: Page, texto: string) {
  const antes = await page.locator('.is-assistant').count();
  await entrada(page).fill(texto);
  await entrada(page).press('Enter');
  await expect(page.locator('.is-assistant')).toHaveCount(antes + 1, { timeout: 45_000 });
  await expect(page.getByRole('button', { name: /^Detener/ })).toHaveCount(0, { timeout: 45_000 });
}

/** Barra lateral visible (a 800 px arranca colapsada en riel). */
async function verBarra(page: Page) {
  const b = await page.locator('[data-slot="sidebar-container"]').first().boundingBox();
  if (!b || b.width < 100) await page.getByRole('button', { name: /(Abrir|Cerrar o abrir) barra lateral/ }).filter({ visible: true }).first().click();
  await expect(historial(page)).toBeVisible();
}

test.describe('paneles sobre el mapa', () => {
  test('desde la tarjeta: abre el plan de la zona, el mapa vuela a ella, Esc cierra y el foco vuelve', async ({ page }) => {
    const errores: string[] = [];
    page.on('pageerror', (x) => errores.push(x.message));
    await abrir(page);
    await preguntar(page, PREGUNTAS.sanIsidro);
    const boton = page.getByRole('button', { name: 'Abrir el plan de la zona' }).last();
    const mapa = page.getByRole('region', { name: /Mapa de zonas/ }).first();
    const antes = await mapa.screenshot({ animations: 'disabled' });
    await boton.click();
    const pestana = page.getByRole('tab', { name: /^Plan por zona · ZI-01/ });
    await expect(pestana).toHaveAttribute('aria-selected', 'true');
    await expect(pestana, 'el foco pasa al panel').toBeFocused();
    await expect(paneles(page).getByRole('heading', { name: 'Plan de prevención por zona' })).toBeAttached();
    await expect(paneles(page).locator('#plan-ZI-01 [aria-expanded="true"]'), 'la zona viene abierta').toBeVisible();
    await page.waitForTimeout(1800);
    expect(Buffer.compare(antes, await mapa.screenshot({ animations: 'disabled' })), 'el mapa se movió').not.toBe(0);
    await page.keyboard.press('Escape');
    await expect(paneles(page)).toHaveCount(0);
    await expect(boton, 'el foco vuelve al botón que lo abrió').toBeFocused();
    expect(errores).toEqual([]);
  });

  test('comandos «/»: /indicadores abre su panel y /mapa abre la vista amplia sin preguntar al asistente', async ({ page }) => {
    await abrir(page);
    await preguntar(page, '/indicadores');
    await expect(page.getByRole('tab', { name: /^Indicadores/, selected: true })).toBeVisible();
    await expect(entrada(page), 'escribir un comando no le quita el foco al chat').toBeFocused();
    const mensajes = await page.locator('.is-user').count();
    await entrada(page).fill('/mapa');
    await entrada(page).press('Enter');
    const ventana = page.getByRole('dialog', { name: 'Mapa' });
    await expect(ventana).toBeVisible();
    await expect(ventana.getByRole('tab', { name: /^Indicadores/ }), 'varios paneles se ven como pestañas').toBeVisible();
    expect(await page.locator('.is-user').count(), '/mapa no va al asistente').toBe(mensajes);
    // Modal: el foco queda atrapado adentro.
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), 'Tab no sale de la ventana').toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(ventana).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /^Indicadores/, selected: true }), 'queda el otro panel').toBeVisible();
  });

  test('paleta Ctrl/Cmd+K: abre el plan de una zona y se maneja con teclado', async ({ page }) => {
    await abrir(page);
    await page.keyboard.press('ControlOrMeta+k');
    const paleta = page.getByRole('dialog', { name: 'Buscar o abrir' });
    await expect(paleta).toBeVisible();
    await expect(paleta.getByRole('combobox')).toBeFocused();
    await page.keyboard.type('ZI-06');
    await page.keyboard.press('Enter');
    await expect(paleta).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /^Plan por zona · ZI-06/, selected: true })).toBeFocused();
    // Pestañas con flechas y cierre con Supr.
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('Calidad de datos');
    await page.keyboard.press('Enter');
    const calidad = page.getByRole('tab', { name: /^Calidad de datos/ });
    await expect(calidad).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('tab', { name: /^Plan por zona/ })).toBeFocused();
    await expect(page.getByRole('tab', { name: /^Plan por zona/ })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Delete');
    await expect(page.getByRole('tab', { name: /^Plan por zona/ })).toHaveCount(0);
    await expect(calidad).toBeFocused();
  });

  test('el panel lateral se redimensiona con teclado', async ({ page }) => {
    await abrir(page);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('dialog', { name: 'Buscar o abrir' }).getByRole('combobox')).toBeFocused();
    await page.keyboard.type('Indicadores');
    await page.keyboard.press('Enter');
    const asa = paneles(page).getByRole('separator', { name: 'Ancho del panel' });
    await expect(asa).toBeVisible();
    const a0 = Number(await asa.getAttribute('aria-valuenow'));
    await asa.focus();
    await page.keyboard.press('Home');
    const min = Number(await asa.getAttribute('aria-valuenow'));
    expect(min).toBeLessThanOrEqual(a0);
    await page.keyboard.press('ArrowLeft');
    // Crece hasta el máximo que deja el mapa (a 800 px el mapa es angosto y el máximo puede ser el mismo mínimo).
    const max = Number(await asa.getAttribute('aria-valuemax'));
    const ahora = Number(await asa.getAttribute('aria-valuenow'));
    if (max > min) expect(ahora).toBeGreaterThan(min); else expect(ahora).toBe(min);
    expect(ahora).toBeLessThanOrEqual(max);
    await page.keyboard.press('End');
    expect(Number(await asa.getAttribute('aria-valuenow'))).toBe(max);
  });
});

test.describe('historial de conversaciones', () => {
  test('cada conversación guarda sus mensajes y sus paneles; nueva, renombrar, fijar, buscar y borrar', async ({ page }) => {
    test.setTimeout(120_000);
    // En DEMO=1 el historial es del rol (demo:funcionario) y lo comparten las dos resoluciones y las demás pruebas:
    // preguntas con el nombre del proyecto para no confundir conversaciones de otra corrida.
    const sufijo = ` (${test.info().project.name})`;
    const META = PREGUNTAS.meta + sufijo, LLUVIA = PREGUNTAS.lluvia47 + sufijo, NOMBRE = 'Meta del plan' + sufijo;
    await abrir(page);
    // Conversación 1: meta + panel de indicadores
    await preguntar(page, META);
    await page.getByRole('button', { name: 'Abrir indicadores' }).last().click();
    await expect(page.getByRole('tab', { name: /^Indicadores/, selected: true })).toBeVisible();
    await page.waitForTimeout(700); // los paneles se guardan con una pausa corta
    // Conversación 2
    await verBarra(page);
    await page.getByRole('button', { name: 'Nueva conversación', exact: true }).filter({ visible: true }).first().click();
    await expect(page.getByRole('heading', { name: '¿Qué quiere revisar hoy?' })).toBeVisible();
    await expect(paneles(page), 'una conversación nueva empieza sin paneles').toHaveCount(0);
    await preguntar(page, LLUVIA);
    await verBarra(page);
    await expect(historial(page).getByRole('button', { name: META, exact: true })).toBeVisible();
    await expect(historial(page).getByRole('button', { name: LLUVIA, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(historial(page).getByText('Hoy')).toBeVisible();

    // Persisten en el servidor: al recargar siguen ahí y la primera recupera su mensaje y su panel.
    await page.reload();
    await verBarra(page);
    await historial(page).getByRole('button', { name: META, exact: true }).click();
    await expect(page.locator('.is-user').getByText(META, { exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: /^Indicadores/ })).toBeVisible();

    // Renombrar con el menú de la conversación
    await verBarra(page);
    await historial(page).getByRole('button', { name: `Opciones de «${META}»` }).click({ force: true });
    await page.getByRole('menuitem', { name: 'Renombrar' }).click();
    const nombre = page.getByRole('textbox', { name: 'Nuevo nombre de la conversación' });
    await nombre.fill(NOMBRE);
    await nombre.press('Enter');
    await expect(historial(page).getByRole('button', { name: NOMBRE, exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: NOMBRE }), 'el encabezado sigue al nombre').toBeVisible();

    // Fijar: pasa al grupo «Fijadas»
    await historial(page).getByRole('button', { name: `Opciones de «${NOMBRE}»` }).click({ force: true });
    await page.getByRole('menuitem', { name: 'Fijar' }).click();
    await expect(historial(page).getByText('Fijadas')).toBeVisible();

    // Buscar
    await page.getByRole('button', { name: 'Buscar conversaciones', exact: true }).filter({ visible: true }).first().click();
    await page.getByRole('textbox', { name: 'Buscar conversaciones' }).fill('llueve 47 mm?' + sufijo);
    await expect(historial(page).getByRole('button', { name: NOMBRE, exact: true })).toHaveCount(0);
    await expect(historial(page).getByRole('button', { name: LLUVIA, exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Buscar conversaciones' }).press('Escape');

    // Borrar pide confirmación; Cancelar no borra.
    await historial(page).getByRole('button', { name: `Opciones de «${NOMBRE}»` }).click({ force: true });
    await page.getByRole('menuitem', { name: 'Borrar' }).click();
    const confirmar = page.getByRole('dialog', { name: '¿Borrar esta conversación?' });
    await expect(confirmar).toContainText('No se puede deshacer');
    await confirmar.getByRole('button', { name: 'Cancelar' }).click();
    await expect(historial(page).getByRole('button', { name: NOMBRE, exact: true })).toBeVisible();
    await historial(page).getByRole('button', { name: `Opciones de «${NOMBRE}»` }).click({ force: true });
    await page.getByRole('menuitem', { name: 'Borrar' }).click();
    await confirmar.getByRole('button', { name: 'Borrar' }).click();
    await expect(historial(page).getByRole('button', { name: NOMBRE, exact: true })).toHaveCount(0);
    // Era la abierta: empieza una nueva.
    await expect(page.getByRole('heading', { name: '¿Qué quiere revisar hoy?' })).toBeVisible();
  });

  test('el historial anterior (un chat por rol en el navegador) pasa a la primera conversación', async ({ page }) => {
    const titulo = `Conversación de antes del historial (${test.info().project.name})`; // el historial demo:campo es compartido
    const viejo = [
      { id: 'u-antes', role: 'user', parts: [{ type: 'text', text: titulo }] },
      { id: 'a-antes', role: 'assistant', parts: [{ type: 'text', text: 'Respuesta guardada en el navegador.' }] },
    ];
    await page.addInitScript((ms) => { try { if (!sessionStorage.getItem('tp-migra')) { localStorage.setItem('chat:campo', JSON.stringify(ms)); localStorage.setItem('rol', 'campo'); sessionStorage.setItem('tp-migra', '1'); } } catch {} }, viejo);
    await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
    await page.goto('/app/');
    await verBarra(page);
    await historial(page).getByRole('button', { name: titulo, exact: true }).click();
    await expect(page.getByText('Respuesta guardada en el navegador.')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('chat:campo')), 'la clave vieja se borra').toBeNull();
  });
});
