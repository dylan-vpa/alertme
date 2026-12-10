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

  test('comandos «/»: /indicadores abre su panel y /mapa deja ver el mapa sin preguntar al asistente; una vista amplia es modal', async ({ page }) => {
    await abrir(page);
    await preguntar(page, '/indicadores');
    await expect(page.getByRole('tab', { name: /^Indicadores/, selected: true })).toBeVisible();
    await expect(entrada(page), 'escribir un comando no le quita el foco al chat').toBeFocused();
    const mensajes = await page.locator('.is-user').count();
    // «/mapa» no abre otro mapa: minimiza las vistas y deja a la vista el mapa de fondo.
    await entrada(page).fill('/mapa');
    await entrada(page).press('Enter');
    await expect(page.getByRole('dialog', { name: 'Mapa' })).toHaveCount(0);
    await expect(paneles(page)).toHaveCount(0);
    await page.getByRole('button', { name: /^Mostrar las vistas abiertas \(1\)/ }).click();
    await expect(page.getByRole('tab', { name: /^Indicadores/, selected: true })).toBeVisible();
    expect(await page.locator('.is-user').count(), '/mapa no va al asistente').toBe(mensajes);
    // Una vista amplia (trae su propio mapa) abre como ventana modal.
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('dialog', { name: 'Buscar o abrir' }).getByRole('combobox')).toBeFocused();
    await page.keyboard.type('Alerta por lluvia');
    await page.keyboard.press('Enter');
    const ventana = page.getByRole('dialog', { name: /^Alerta por lluvia/ });
    await expect(ventana).toBeVisible();
    await expect(ventana.getByRole('tab', { name: /^Indicadores/ }), 'varios paneles se ven como pestañas').toBeVisible();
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

test.describe('pestañas de los paneles', () => {
  const abrirPorPaleta = async (page: Page, nombre: string) => {
    const paleta = page.getByRole('dialog', { name: 'Buscar o abrir' });
    // Justo después de cargar, el atajo puede llegar antes de que la app escuche el teclado: se reintenta solo si no abrió.
    await expect(async () => {
      if (!(await paleta.count())) await page.keyboard.press('ControlOrMeta+k');
      await expect(paleta.getByRole('combobox')).toBeFocused({ timeout: 2000 });
    }).toPass({ timeout: 15_000 });
    await page.keyboard.type(nombre);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('tab', { name: new RegExp(`^${nombre}`), selected: true })).toBeVisible();
  };
  const orden = (page: Page) => paneles(page).getByRole('tab').evaluateAll((ts) => ts.map((t) => t.id.replace('pestana-', '')));

  test('se reordenan arrastrando y con Ctrl+Mayús+flechas', async ({ page }) => {
    await abrir(page);
    for (const v of ['Plan por zona', 'Indicadores', 'Calidad de datos']) await abrirPorPaleta(page, v);
    expect(await orden(page)).toEqual(['plan', 'indicadores', 'calidad']);
    // Arrastrar «Indicadores» sobre la mitad izquierda de «Plan por zona» la deja primera.
    // (En pantallas angostas las pestañas se desplazan: se lleva la lista al inicio para que ambas se vean.)
    await paneles(page).getByRole('tablist').evaluate((el) => { el.scrollLeft = 0; });
    const plan = page.locator('#pestana-plan').locator('..');
    const caja = (await plan.boundingBox())!;
    await page.locator('#pestana-indicadores').locator('..').dragTo(plan, { targetPosition: { x: Math.round(caja.width * 0.3), y: caja.height / 2 } });
    expect(await orden(page)).toEqual(['indicadores', 'plan', 'calidad']);
    // Teclado: la pestaña activa se mueve con Ctrl+Mayús+flecha y conserva el foco.
    await page.locator('#pestana-calidad').click();
    await page.keyboard.press('Control+Shift+ArrowLeft');
    expect(await orden(page)).toEqual(['indicadores', 'calidad', 'plan']);
    await expect(page.locator('#pestana-calidad')).toBeFocused();
  });

  test('cada panel recuerda su ancho', async ({ page }) => {
    await abrir(page);
    await abrirPorPaleta(page, 'Plan por zona');
    const asa = paneles(page).getByRole('separator', { name: 'Ancho del panel' });
    await asa.focus();
    await page.keyboard.press('Home');
    const min = Number(await asa.getAttribute('aria-valuenow'));
    await abrirPorPaleta(page, 'Indicadores');
    await asa.focus();
    await page.keyboard.press('End');
    const max = Number(await asa.getAttribute('aria-valuenow'));
    test.skip(max === min, 'a esta resolución el mapa no deja margen para dos anchos distintos');
    await page.locator('#pestana-plan').click();
    await expect(asa).toHaveAttribute('aria-valuenow', String(min));
    await page.locator('#pestana-indicadores').click();
    await expect(asa).toHaveAttribute('aria-valuenow', String(max));
  });

  test('«Ver al lado» muestra dos paneles en columnas sin taparse', async ({ page }) => {
    await abrir(page);
    await abrirPorPaleta(page, 'Plan por zona');
    await abrirPorPaleta(page, 'Indicadores');
    const dividir = paneles(page).getByRole('button', { name: 'Ver otra pestaña al lado' });
    const mapa = (await page.getByRole('region', { name: /Mapa de zonas/ }).first().boundingBox())!;
    if (mapa.width < 300 * 2 + 36) {
      // Sin espacio para dos columnas el botón no se ofrece.
      await expect(dividir).toHaveCount(0);
      return;
    }
    await dividir.click();
    const lado = page.getByRole('region', { name: 'Al lado: Plan por zona' });
    await expect(lado).toBeVisible();
    await expect(paneles(page).getByRole('tab', { name: /^Indicadores/, selected: true })).toBeVisible();
    await page.waitForTimeout(500); // fin de la animación de entrada
    const a = (await lado.boundingBox())!;
    const b = (await page.getByRole('region', { name: 'Paneles abiertos' }).boundingBox())!;
    expect(a.x + a.width, 'las columnas no se tapan').toBeLessThanOrEqual(b.x);
    expect(a.x, 'quedan dentro del mapa').toBeGreaterThanOrEqual(mapa.x);
    // Intercambiar y quitar de al lado.
    await lado.getByRole('button', { name: 'Intercambiar con el panel principal' }).click();
    await expect(page.getByRole('region', { name: 'Al lado: Indicadores' })).toBeVisible();
    await page.getByRole('region', { name: 'Al lado: Indicadores' }).getByRole('button', { name: /^Quitar «Indicadores» de al lado/ }).click();
    await expect(page.getByRole('region', { name: /^Al lado:/ })).toHaveCount(0);
    expect((await orden(page)).sort()).toEqual(['indicadores', 'plan']);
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
