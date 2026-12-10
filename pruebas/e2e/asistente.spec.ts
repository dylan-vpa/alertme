// El Asistente como pantalla única: las vistas se abren como ventanas flotantes sobre el chat y el mapa (desde las tarjetas del chat,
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

const ventana = (page: Page, nombre: string | RegExp) => page.getByRole('dialog', { name: typeof nombre === 'string' ? new RegExp(`^${nombre}`) : nombre });
const caja = async (l: import('@playwright/test').Locator) => { const b = await l.boundingBox(); expect(b).not.toBeNull(); return b!; };

/** Abre una vista con la paleta (Ctrl/Cmd+K). */
async function abrirPorPaleta(page: Page, nombre: string) {
  const paleta = page.getByRole('dialog', { name: 'Buscar o abrir' });
  // Justo después de cargar, el atajo puede llegar antes de que la app escuche el teclado: se reintenta solo si no abrió.
  await expect(async () => {
    if (!(await paleta.count())) await page.keyboard.press('ControlOrMeta+k');
    await expect(paleta.getByRole('combobox')).toBeFocused({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await page.keyboard.type(nombre);
  await page.keyboard.press('Enter');
  await expect(ventana(page, nombre)).toBeVisible();
}

test.describe('ventanas sobre el chat y el mapa', () => {
  test('desde la tarjeta: abre el plan de la zona, el mapa vuela a ella, Esc cierra y el foco vuelve', async ({ page }) => {
    const errores: string[] = [];
    page.on('pageerror', (x) => errores.push(x.message));
    await abrir(page);
    await preguntar(page, PREGUNTAS.sanIsidro);
    const boton = page.getByRole('button', { name: 'Abrir el plan de la zona' }).last();
    const mapa = page.getByRole('region', { name: /Mapa de zonas/ }).first();
    const antes = await mapa.screenshot({ animations: 'disabled' });
    await boton.click();
    const v = ventana(page, /^Plan · ZI-01/);
    await expect(v, 'el foco pasa a la ventana').toBeFocused();
    await expect(v.getByRole('heading', { name: 'Plan de prevención por zona' })).toBeAttached();
    await expect(v.locator('#plan-ZI-01 [aria-expanded="true"]'), 'la zona viene abierta').toBeVisible();
    await page.waitForTimeout(1800);
    expect(Buffer.compare(antes, await mapa.screenshot({ animations: 'disabled' })), 'el mapa se movió').not.toBe(0);
    await page.keyboard.press('Escape');
    await expect(paneles(page)).toHaveCount(0);
    await expect(boton, 'el foco vuelve al botón que lo abrió').toBeFocused();
    expect(errores).toEqual([]);
  });

  test('el mapa se cierra, se abre y se maximiza; /mapa lo muestra sin preguntar al asistente; las ventanas no bloquean', async ({ page }) => {
    await abrir(page);
    await preguntar(page, '/indicadores');
    await expect(ventana(page, 'Indicadores')).toBeVisible();
    await expect(entrada(page), 'escribir un comando no le quita el foco al chat').toBeFocused();
    const mapa = page.getByRole('region', { name: /Mapa de zonas/ }).first();
    const iconoMapa = page.getByRole('navigation', { name: 'Vistas' }).getByRole('button', { name: 'Mostrar mapa' });
    const conIcono = await iconoMapa.isVisible(); // el encabezado muestra los íconos desde 1024 px
    // Cerrar el mapa: queda el chat solo, y la ventana sigue abierta.
    // (A 800 px la ventana tapa los botones del mapa: se usan con el teclado, que también vale.)
    await page.getByRole('button', { name: 'Cerrar el mapa' }).press('Enter');
    await expect(mapa).toBeHidden();
    await expect(entrada(page)).toBeVisible();
    await expect(ventana(page, 'Indicadores')).toBeVisible();
    if (conIcono) {
      await expect(iconoMapa).toHaveAttribute('aria-pressed', 'false');
      await iconoMapa.click();
      await expect(mapa).toBeVisible();
      await expect(iconoMapa).toHaveAttribute('aria-pressed', 'true');
      await iconoMapa.click();
      await expect(mapa, 'el ícono del mapa lo abre y lo cierra').toBeHidden();
    }
    // «/mapa» lo vuelve a mostrar, sin ir al asistente.
    const mensajes = await page.locator('.is-user').count();
    await entrada(page).fill('/mapa');
    await entrada(page).press('Enter');
    await expect(mapa).toBeVisible();
    expect(await page.locator('.is-user').count(), '/mapa no va al asistente').toBe(mensajes);
    // Maximizado: ocupa el lugar del chat; se restaura igual.
    await page.getByRole('button', { name: 'Maximizar el mapa' }).press('Enter');
    await expect(page.getByRole('region', { name: 'Asistente' })).toBeHidden();
    const m = await caja(mapa);
    expect(m.width, 'el mapa ocupa casi todo el ancho').toBeGreaterThan((page.viewportSize()!.width - 300) * 0.85);
    await expect(ventana(page, 'Indicadores'), 'la ventana sigue encima').toBeVisible();
    await page.getByRole('button', { name: 'Restaurar el mapa junto al chat' }).press('Enter');
    await expect(page.getByRole('region', { name: 'Asistente' })).toBeVisible();
    // Una vista amplia (trae su propio mapa) también es una ventana más: no es modal y conviven.
    await abrirPorPaleta(page, 'Alertas');
    await expect(ventana(page, 'Indicadores'), 'varias ventanas abiertas a la vez').toBeAttached();
    await expect(ventana(page, 'Alertas')).toHaveAttribute('aria-modal', 'false');
    await page.keyboard.press('Escape');
    await expect(ventana(page, 'Alertas')).toHaveCount(0);
    await expect(ventana(page, 'Indicadores'), 'queda la otra ventana, con el foco').toBeFocused();
  });

  test('paleta Ctrl/Cmd+K: abre el plan de una zona; la última abierta queda al frente y Esc la cierra', async ({ page }) => {
    await abrir(page);
    await page.keyboard.press('ControlOrMeta+k');
    const paleta = page.getByRole('dialog', { name: 'Buscar o abrir' });
    await expect(paleta).toBeVisible();
    await expect(paleta.getByRole('combobox')).toBeFocused();
    await page.keyboard.type('ZI-06');
    await page.keyboard.press('Enter');
    await expect(paleta).toHaveCount(0);
    await expect(ventana(page, /^Plan · ZI-06/)).toBeFocused();
    await abrirPorPaleta(page, 'Calidad de datos');
    await expect(ventana(page, 'Calidad de datos')).toBeFocused();
    const z = (n: string | RegExp) => ventana(page, n).evaluate((e) => Number(getComputedStyle(e).zIndex));
    expect(await z('Calidad de datos'), 'la última abierta queda al frente').toBeGreaterThan(await z(/^Plan/));
    // Tocar la de atrás la trae al frente.
    await ventana(page, /^Plan/).locator(`#ventana-t-plan`).click();
    expect(await z(/^Plan/)).toBeGreaterThan(await z('Calidad de datos'));
    await ventana(page, /^Plan/).focus();
    await page.keyboard.press('Escape');
    await expect(ventana(page, /^Plan/)).toHaveCount(0);
    await expect(ventana(page, 'Calidad de datos')).toBeFocused();
  });
});

test.describe('ventanas: mover, tamaño, minimizar y maximizar', () => {
  test('Plan y Alertas reúnen sus vistas en pestañas; Calidad de datos está en Configuración', async ({ page }) => {
    await abrir(page);
    const porPaleta = async (texto: string) => {
      const paleta = page.getByRole('dialog', { name: 'Buscar o abrir' });
      await expect(async () => {
        if (!(await paleta.count())) await page.keyboard.press('ControlOrMeta+k');
        await expect(paleta.getByRole('combobox')).toBeFocused({ timeout: 2000 });
      }).toPass({ timeout: 15_000 });
      await page.keyboard.type(texto);
      await paleta.getByRole('option', { name: new RegExp(`^${texto}`) }).first().click();
    };
    await porPaleta('Plan territorial');
    const plan = ventana(page, 'Plan');
    await expect(plan.getByRole('tab', { name: 'Territorial' })).toHaveAttribute('aria-selected', 'true');
    await plan.getByRole('tab', { name: 'Por zona' }).click();
    await expect(plan.getByRole('heading', { name: 'Plan de prevención por zona' })).toBeVisible();
    await porPaleta('Ciclo de alertas');
    const alertas = ventana(page, 'Alertas');
    await expect(alertas.getByRole('tab', { name: 'Ciclo de alertas' })).toHaveAttribute('aria-selected', 'true');
    await alertas.getByRole('tab', { name: 'Por lluvia' }).click();
    await expect(alertas.getByRole('heading', { name: 'Alerta por lluvia' })).toBeVisible();
    const barra = page.getByRole('navigation', { name: 'Vistas' });
    if (await barra.isVisible()) {
      const iconos = await barra.getByRole('button').evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')));
      expect(iconos.filter((x) => /Plan territorial|Ciclo de alertas|Calidad de datos/.test(x ?? ''))).toEqual([]);
    }
    const config = page.getByRole('button', { name: 'Configuración', exact: true }).filter({ visible: true });
    if (!(await config.count())) await page.getByRole('button', { name: /(Abrir|Cerrar o abrir) barra lateral/ }).filter({ visible: true }).first().click();
    await config.first().click();
    await page.getByRole('tab', { name: 'Calidad de datos' }).click();
    await expect(page.getByRole('heading', { name: /Calidad/ }).first()).toBeVisible();
  });

  test('la barra no muestra las herramientas de apoyo; se abren desde la ventana que las usa', async ({ page }) => {
    await abrir(page);
    const barra = page.getByRole('navigation', { name: 'Vistas' });
    test.skip(!(await barra.isVisible()), 'el encabezado muestra los íconos desde 1024 px');
    await expect(barra.getByRole('button', { name: 'Abrir Campañas y alertas' })).toBeVisible();
    await expect(barra.getByRole('button', { name: /Predio por dirección|Agente ciudadano/ })).toHaveCount(0);
    await barra.getByRole('button', { name: 'Abrir Campañas y alertas' }).click();
    await ventana(page, 'Campañas y alertas').getByRole('button', { name: /^Probar el agente/ }).click();
    await expect(ventana(page, 'Agente ciudadano')).toBeVisible();
    await barra.getByRole('button', { name: 'Abrir Ciudadanía' }).click();
    await ventana(page, 'Ciudadanía').getByRole('button', { name: 'Buscar un predio por dirección' }).click();
    await expect(ventana(page, 'Predio por dirección')).toBeVisible();
  });

  test('el contenido largo de cada ventana se recorre con la rueda', async ({ page }) => {
    test.setTimeout(120_000);
    await abrir(page);
    const iconos = page.getByRole('navigation', { name: 'Vistas' }).getByRole('button', { name: /^Abrir / });
    test.skip(!(await iconos.first().isVisible()), 'el encabezado muestra los íconos desde 1024 px');
    for (const nombre of await iconos.evaluateAll((bs) => bs.map((b) => b.getAttribute('aria-label')!.replace(/^Abrir /, '')))) {
      await page.getByRole('navigation', { name: 'Vistas' }).getByRole('button', { name: `Abrir ${nombre}`, exact: true }).click();
      const v = ventana(page, nombre);
      await expect(v).toBeVisible();
      await page.waitForTimeout(600); // datos y animación de entrada
      // Lo que se desplaza dentro de la ventana (su contenedor o el de la vista) debe bajar con la rueda si no cabe.
      const largo = await v.evaluate((el) => [...el.querySelectorAll<HTMLElement>('*')].some((e) => e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)));
      if (largo) {
        const b = await caja(v);
        // A la izquierda: en las ventanas amplias la derecha es un mapa, donde la rueda hace zoom.
        await page.mouse.move(b.x + b.width * 0.2, b.y + b.height / 2);
        await page.mouse.wheel(0, 600);
        await expect.poll(() => v.evaluate((el) => [...el.querySelectorAll<HTMLElement>('*')].some((e) => e.scrollTop > 0)), `«${nombre}» se desplaza`).toBe(true);
      }
      await v.getByRole('button', { name: /^Cerrar «/ }).click();
      await expect(v).toHaveCount(0);
    }
  });

  test('se mueven arrastrando la barra y con teclado; cambian de tamaño y lo recuerdan', async ({ page }) => {
    await abrir(page);
    await abrirPorPaleta(page, 'Indicadores');
    const v = ventana(page, 'Indicadores');
    await page.waitForTimeout(300); // fin de la animación de entrada
    // Teclado: flechas sobre el botón de tamaño (más angosta y más baja) y sobre el de mover.
    const a = await caja(v);
    await v.getByRole('button', { name: 'Cambiar el tamaño de «Indicadores» con las flechas' }).focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowLeft');
    const b = await caja(v);
    expect(Math.round(a.width - b.width), 'más angosta, sin bajar de 320 px').toBe(Math.min(24, Math.round(a.width) - 320));
    expect(Math.round(a.height - b.height)).toBe(96);
    await v.getByRole('button', { name: 'Mover «Indicadores» con las flechas' }).focus();
    await page.keyboard.press('ArrowLeft');
    expect(Math.round(b.x - (await caja(v)).x)).toBe(24);
    // Arrastrar la barra de título.
    const b2 = await caja(v);
    const t = await caja(v.locator('#ventana-t-indicadores'));
    await page.mouse.move(t.x + 20, t.y + t.height / 2);
    await page.mouse.down();
    await page.mouse.move(t.x - 20, t.y + t.height / 2 + 30, { steps: 6 });
    await page.mouse.move(t.x - 80, t.y + t.height / 2 + 60, { steps: 6 });
    await page.mouse.up();
    const c = await caja(v);
    expect(Math.round(b2.x - c.x), 'se movió a la izquierda').toBe(100);
    expect(Math.round(c.y - b2.y), 'y hacia abajo').toBe(60);
    // Se recuerda: al cerrarla y abrirla otra vez (y al recargar) vuelve donde estaba.
    await page.keyboard.press('Escape');
    await expect(v).toHaveCount(0);
    await abrirPorPaleta(page, 'Indicadores');
    await page.waitForTimeout(300);
    const d = await caja(v);
    expect([Math.round(d.x), Math.round(d.width), Math.round(d.height)]).toEqual([Math.round(c.x), Math.round(c.width), Math.round(c.height)]);
    await page.reload();
    await abrirPorPaleta(page, 'Indicadores');
    await page.waitForTimeout(300);
    expect(Math.round((await caja(v)).width), 'tras recargar').toBe(Math.round(c.width));
  });

  test('minimizar va a la barra de abajo; maximizar llena el espacio y doble clic la restaura', async ({ page }) => {
    await abrir(page);
    await abrirPorPaleta(page, 'Plan');
    await abrirPorPaleta(page, 'Indicadores');
    const v = ventana(page, 'Indicadores');
    await v.getByRole('button', { name: 'Minimizar «Indicadores»' }).click();
    await expect(v).toHaveCount(0);
    const barra = page.getByRole('navigation', { name: 'Ventanas minimizadas' });
    await expect(ventana(page, 'Plan'), 'el foco pasa a la que queda').toBeFocused();
    await barra.getByRole('button', { name: 'Restaurar «Indicadores»' }).click();
    await expect(v).toBeFocused();
    await expect(barra).toHaveCount(0);
    // Maximizar: ocupa todo el espacio de trabajo.
    await v.getByRole('button', { name: 'Maximizar «Indicadores»' }).click();
    await page.waitForTimeout(250);
    const area = await caja(paneles(page));
    const m = await caja(v);
    expect([Math.round(m.x), Math.round(m.y), Math.round(m.width), Math.round(m.height)]).toEqual([Math.round(area.x), Math.round(area.y), Math.round(area.width), Math.round(area.height)]);
    await v.locator('#ventana-t-indicadores').dblclick();
    await expect(v.getByRole('button', { name: 'Maximizar «Indicadores»' })).toBeVisible();
    expect(Math.round((await caja(v)).width)).toBeLessThan(Math.round(area.width));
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
    await expect(ventana(page, 'Indicadores')).toBeVisible();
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
    await expect(ventana(page, 'Indicadores')).toBeVisible();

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
