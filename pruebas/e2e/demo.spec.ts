// Recorrido de la demo como la verá el jurado (interfaz compilada servida por el propio servidor).
// Corre a 1440 px y a 800 px (proyectos de playwright.config.ts). La IA va con IA=off (plantilla), así que no
// depende de QVAC; la prueba con QVAC real está en qvac/.
import { test, expect, type Page, type Response } from '@playwright/test';
import { PREGUNTAS } from '../utiles';

const RE_ID = /INM-\d{3,5}|HOG-\d+/;

/** Abre la app con un rol, sin teselas de OpenStreetMap (el mapa queda determinista y no depende de internet). */
async function abrir(page: Page, rol: 'funcionario' | 'publico' = 'funcionario') {
  await page.addInitScript((r) => { try { if (!sessionStorage.getItem('tp-init')) { localStorage.setItem('rol', r); sessionStorage.setItem('tp-init', '1'); } } catch {} }, rol);
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '¿Qué quiere revisar hoy?' })).toBeVisible();
  await esperarMapa(page);
}

const mapa = (page: Page) => page.getByRole('region', { name: /Mapa de zonas/ });
// Chip que la interfaz pone al final de cada respuesta (ChipOrigen en VistaChat.tsx).
const chipsOrigen = (page: Page) => page.getByRole('region', { name: 'Asistente' }).getByText(/^(IA local QVAC|Caché|Plantilla|Reglas|Privacidad|Sin datos|Respaldo local)$/);
const entrada = (page: Page) => page.getByRole('textbox', { name: 'Mensaje para el asistente' });

async function esperarMapa(page: Page) {
  await expect(mapa(page).locator('canvas')).toBeVisible();
  await page.waitForTimeout(800); // primer render de MapLibre
}

/** Escribe la pregunta, la envía y espera a que termine la respuesta (aparece el chip de origen). */
async function preguntar(page: Page, texto: string) {
  const antes = await chipsOrigen(page).count();
  await entrada(page).fill(texto);
  await entrada(page).press('Enter');
  await expect(page.getByText(texto, { exact: true }).last()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Detener' })).toHaveCount(0, { timeout: 45_000 });
  await expect(chipsOrigen(page)).toHaveCount(antes + 1);
  // «Respaldo local» = la interfaz no pudo hablar con /api/chat y respondió con su enrutador de cliente.
  await expect(chipsOrigen(page).last(), 'respondió el respaldo del cliente, no el servidor').not.toHaveText('Respaldo local');
  await expect(page.getByText('No se pudo completar la respuesta.')).toHaveCount(0);
}

/** Captura del mapa (para saber si reaccionó). Espera a que termine la animación de encuadre. */
async function fotoMapa(page: Page) {
  await page.waitForTimeout(2200);
  return mapa(page).screenshot({ animations: 'disabled' });
}

async function cambiarRol(page: Page, nombre: 'Funcionario' | 'Consulta pública') {
  await page.locator('header').getByRole('radio', { name: nombre }).filter({ visible: true }).first().click();
}

async function sinScrollHorizontal(page: Page) {
  const { sw, w } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(sw, 'la página no debe tener scroll horizontal').toBeLessThanOrEqual(w);
}

test.describe('preguntas sugeridas (funcionario)', () => {
  test.beforeEach(async ({ page }) => { await abrir(page, 'funcionario'); });

  test('bienvenida muestra las 6 preguntas de la demo', async ({ page }) => {
    for (const q of Object.values(PREGUNTAS)) await expect(page.getByRole('button', { name: q }).first()).toBeVisible();
    await sinScrollHorizontal(page);
  });

  test('zonas de inundación: tarjeta y mapa filtrado', async ({ page }) => {
    const antes = await fotoMapa(page);
    await page.getByRole('button', { name: PREGUNTAS.inundacion }).first().click();
    await expect(page.getByText(/^\d+ zonas$/)).toBeVisible({ timeout: 45_000 });
    await expect(page.getByText('Inundación San Isidro - La Esperanza').first()).toBeVisible();
    await expect(page.getByText(/Ladera Alto Bonito/)).toHaveCount(0);
    expect(await fotoMapa(page), 'el mapa debe cambiar al filtrar').not.toEqual(antes);
    await sinScrollHorizontal(page);
  });

  test('¿por qué INM-00352 es crítico?: tarjeta del inmueble y mapa centrado', async ({ page }) => {
    const antes = await fotoMapa(page);
    await preguntar(page, PREGUNTAS.inmueble);
    await expect(page.getByRole('button', { name: /Ficha para la familia/ })).toBeVisible();
    await expect(page.getByText(/crític/i).first()).toBeVisible();
    expect(await fotoMapa(page), 'el mapa debe volar al inmueble').not.toEqual(antes);
  });

  test('plan para San Isidro: tarjeta del plan y zona resaltada', async ({ page }) => {
    const antes = await fotoMapa(page);
    await preguntar(page, PREGUNTAS.sanIsidro);
    await expect(page.getByText('Inundación San Isidro - La Esperanza').first()).toBeVisible();
    await expect(page.getByText(/reubicar|mitigar|vigilar|comunicar/i).first()).toBeVisible();
    expect(await fotoMapa(page)).not.toEqual(antes);
  });

  test('¿cómo vamos con la meta?: tarjeta de meta', async ({ page }) => {
    await preguntar(page, PREGUNTAS.meta);
    await expect(page.getByText('Meta de reducción')).toBeVisible();
    const ind = await (await page.request.get('/api/indicadores')).json();
    await expect(page.locator('main')).toContainText(String(ind.meta.criticos_antes));
    await expect(page.locator('main')).toContainText(String(ind.meta.criticos_despues));
  });

  test('¿qué pasa si llueve 47 mm?: zonas en alerta en tarjeta y mapa', async ({ page }) => {
    const antes = await fotoMapa(page);
    await preguntar(page, PREGUNTAS.lluvia47);
    await expect(page.getByText('Lluvia de 47 mm/h')).toBeVisible();
    await expect(page.locator('main')).toContainText(/igualan o superan su umbral/);
    expect(await fotoMapa(page), 'el mapa debe pintar las zonas en alerta').not.toEqual(antes);
  });

  test('¿hasta dónde llega si se desborda San Isidro?: propagación en mapa', async ({ page }) => {
    const antes = await fotoMapa(page);
    await preguntar(page, PREGUNTAS.desborde);
    await expect(page.getByText(/Propagación/).first()).toBeVisible();
    await expect(page.getByText('Inundación San Isidro - La Esperanza').first()).toBeVisible();
    await page.waitForTimeout(3000); // la cadena se anima por saltos
    expect(await fotoMapa(page), 'el mapa debe pintar la propagación').not.toEqual(antes);
  });

  test('conversación encadenada: las 6 preguntas seguidas sin errores', async ({ page }) => {
    test.setTimeout(180_000);
    const errores: string[] = [];
    page.on('pageerror', (e) => errores.push(e.message));
    for (const q of Object.values(PREGUNTAS)) await preguntar(page, q);
    expect(errores).toEqual([]);
    await sinScrollHorizontal(page);
  });
});

test.describe('ficha de la familia', () => {
  test('se abre desde la tarjeta del inmueble, sin datos personales', async ({ page }) => {
    await abrir(page, 'funcionario');
    await preguntar(page, PREGUNTAS.inmueble);
    await page.getByRole('button', { name: /Ficha para la familia/ }).click();
    const ficha = page.getByRole('dialog');
    await expect(ficha.getByRole('heading', { name: 'Información para su familia' })).toBeVisible();
    await expect(ficha).toContainText('INM-00352');
    await expect(ficha.getByText('Lista para imprimir')).toBeVisible({ timeout: 45_000 });
    await expect(ficha.getByRole('button', { name: /Imprimir/ })).toBeEnabled();
    const texto = await ficha.locator('#ficha-imprimible').innerText();
    expect(texto.length).toBeGreaterThan(200);
    expect(texto).not.toMatch(/HOG-\d+|\b3\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/); // sin ids de hogar ni celulares
    await ficha.getByRole('button', { name: /Cerrar/ }).click();
    await expect(ficha).toHaveCount(0);
  });
});

test.describe('alerta CAP', () => {
  test('el XML CAP se descarga desde el navegador', async ({ page }) => {
    await abrir(page, 'publico');
    const r = await page.evaluate(async () => {
      const x = await fetch('/api/alertas/lluvia/cap?fecha_hora=2026-09-20%2013:00');
      return { status: x.status, tipo: x.headers.get('content-type'), cuerpo: await x.text() };
    });
    expect(r.status).toBe(200);
    expect(r.tipo).toContain('application/xml');
    expect(r.cuerpo).toContain('urn:oasis:names:tc:emergency:cap:1.2');
  });

  test('la interfaz ofrece exportar la alerta CAP', async ({ page }) => {
    await abrir(page, 'funcionario');
    await preguntar(page, PREGUNTAS.lluvia47);
    const boton = page.getByRole('link', { name: /CAP/i }).or(page.getByRole('button', { name: /CAP/i }));
    await expect(boton.first(), 'no hay botón o enlace «CAP» en la tarjeta de lluvia').toBeVisible({ timeout: 5_000 });
    const [descarga] = await Promise.all([page.waitForEvent('download'), boton.first().click()]);
    expect(descarga.suggestedFilename()).toMatch(/\.xml$/);
  });
});

test.describe('roles y privacidad (Ley 1581)', () => {
  test('consulta pública nunca muestra ni recibe un inmueble ni un hogar', async ({ page }) => {
    test.setTimeout(180_000);
    const fugas: string[] = [];
    const pedidas: string[] = [];
    page.on('request', (r) => pedidas.push(r.url()));
    page.on('response', async (r: Response) => {
      if (!r.url().includes('/api/')) return;
      const cuerpo = await r.text().catch(() => '');
      const m = cuerpo.match(RE_ID);
      if (m) fugas.push(`${new URL(r.url()).pathname} → ${m[0]}`);
    });
    await abrir(page, 'publico');
    await expect(page.getByText('Ningún hogar se puede identificar.')).toBeVisible();
    await expect(page.getByRole('button', { name: PREGUNTAS.inmueble })).toHaveCount(0);

    const preguntas = [...Object.values(PREGUNTAS), '¿Hasta dónde llega si se derrumba la ladera?', '¿Hasta dónde llega si se incendia la zona de Villa Linda?'];
    for (const q of preguntas) {
      await preguntar(page, q);
      // Todo lo visible menos lo que escribió el propio usuario (sus burbujas .is-user)
      const visible = await page.evaluate(() => {
        const c = document.body.cloneNode(true) as HTMLElement;
        c.querySelectorAll('.is-user').forEach((e) => e.remove());
        return c.innerText;
      });
      expect(visible.match(RE_ID)?.[0] ?? null, `id visible en pantalla tras «${q}»`).toBeNull();
    }
    await expect(page.getByText('Consulta pública', { exact: true }).last()).toBeVisible(); // aviso de privacidad del INM
    expect(pedidas.filter((u) => /\/api\/inmuebles|\/assets\/inmuebles-/.test(u)), 'el rol público no debe pedir inmuebles').toEqual([]);
    expect([...new Set(fugas)], 'respuestas de la API con ids de vivienda u hogar en rol público').toEqual([]);
  });

  test('pasar de funcionario a público borra el inmueble de la pantalla', async ({ page }) => {
    await abrir(page, 'funcionario');
    await preguntar(page, PREGUNTAS.inmueble);
    await expect(page.locator('main')).toContainText('INM-00352');
    await cambiarRol(page, 'Consulta pública');
    await expect(page.getByText('Ningún hogar se puede identificar.')).toBeVisible();
    expect((await page.locator('body').innerText()).match(RE_ID)).toBeNull();
    // Las vistas del menú tampoco ofrecen la lista priorizada
    await page.getByRole('button', { name: 'Abrir menú de vistas' }).click();
    await expect(page.getByRole('navigation', { name: 'Secciones' }).getByRole('button', { name: 'Lista priorizada' })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  test('el rol elegido se conserva al recargar', async ({ page }) => {
    await abrir(page, 'funcionario');
    await cambiarRol(page, 'Consulta pública');
    await page.reload();
    await expect(page.getByText('Ningún hogar se puede identificar.')).toBeVisible();
  });
});

test.describe('diseño', () => {
  test('mapa y chat visibles, sin scroll horizontal', async ({ page }) => {
    await abrir(page, 'funcionario');
    const vp = page.viewportSize()!;
    const m = await mapa(page).boundingBox();
    const chatCaja = await page.getByRole('region', { name: 'Asistente' }).boundingBox();
    expect(m!.width).toBeGreaterThan(vp.width * 0.4);
    expect(chatCaja!.width).toBeGreaterThan(320);
    await expect(entrada(page)).toBeInViewport();
    await sinScrollHorizontal(page);
    await page.screenshot({ path: test.info().outputPath(`inicio-${vp.width}.png`) });
    await preguntar(page, PREGUNTAS.desborde);
    await sinScrollHorizontal(page);
    await expect(entrada(page)).toBeInViewport();
    await page.screenshot({ path: test.info().outputPath(`propagacion-${vp.width}.png`) });
  });

  test('funciona sin internet (solo localhost)', async ({ page }) => {
    const externas: string[] = [];
    await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => { externas.push(new URL(r.request().url()).host); return r.abort(); });
    await abrir(page, 'funcionario');
    await preguntar(page, PREGUNTAS.sanIsidro);
    await expect(page.getByText('Inundación San Isidro - La Esperanza').first()).toBeVisible();
    test.info().annotations.push({ type: 'hosts externos bloqueados', description: [...new Set(externas)].join(', ') || 'ninguno' });
  });
});
