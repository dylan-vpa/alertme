// Recorrido de la demo como la verá el jurado (interfaz compilada servida por el propio servidor).
// Corre a 1440 px y a 800 px (proyectos de playwright.config.ts). La IA va con IA=off (plantilla), así que no
// depende de QVAC; la prueba con QVAC real está en qvac/.
import { test, expect, type Page, type Response } from '@playwright/test';
import { PREGUNTAS } from '../utiles';

const RE_ID = /INM-\d{3,5}|HOG-\d+/;

/** Abre la app con un rol, sin teselas de OpenStreetMap (el mapa queda determinista y no depende de internet). */
const BIENVENIDA = { funcionario: '¿Qué quiere revisar hoy?', campo: '¿Qué visita hoy?', publico: /Escribe tu barrio/ } as const;
type Rol = keyof typeof BIENVENIDA;

async function abrir(page: Page, rol: Rol = 'funcionario') {
  await page.addInitScript((r) => { try { if (!sessionStorage.getItem('tp-init')) { localStorage.setItem('rol', r); sessionStorage.setItem('tp-init', '1'); } } catch {} }, rol);
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/app/');
  await expect(page.getByRole('heading', { name: BIENVENIDA[rol] })).toBeVisible();
  await esperarMapa(page);
}

const mapa = (page: Page) => page.getByRole('region', { name: /Mapa de zonas/ });
// Chip que la interfaz pone al final de cada respuesta (ChipOrigen en VistaChat.tsx).
const chipsOrigen = (page: Page) => page.getByRole('region', { name: 'Asistente' }).getByText(/^(IA local QVAC|Caché|Plantilla|Reglas|Privacidad|Sin datos|Respaldo local)$/);
const chatRegion = (page: Page) => page.getByRole('region', { name: 'Asistente' });
const entrada = (page: Page) => page.getByRole('textbox', { name: 'Mensaje para el asistente' });

async function esperarMapa(page: Page) {
  await expect(mapa(page).locator('canvas')).toBeVisible();
  await page.waitForTimeout(800); // primer render de MapLibre
}

/** Escribe la pregunta, la envía y espera a que termine la respuesta (chip de origen en el último mensaje). */
async function preguntar(page: Page, texto: string) {
  const respuestas = page.locator('.is-assistant');
  const antes = await respuestas.count();
  await entrada(page).fill(texto);
  await entrada(page).press('Enter');
  await expect(page.locator('.is-user').getByText(texto, { exact: true }).last()).toBeVisible();
  await expect(respuestas).toHaveCount(antes + 1, { timeout: 45_000 });
  await expect(page.getByRole('button', { name: /^Detener/ })).toHaveCount(0, { timeout: 45_000 });
  await expect(chipsOrigen(page).last()).toBeVisible();
  // «Respaldo local» = la interfaz no pudo hablar con /api/chat y respondió con su enrutador de cliente.
  await expect(chipsOrigen(page).last(), 'respondió el respaldo del cliente, no el servidor').not.toHaveText('Respaldo local');
  await expect(page.getByText('No se pudo completar la respuesta.')).toHaveCount(0);
}

/** Captura del mapa (para saber si reaccionó). Espera a que termine la animación de encuadre. */
async function fotoMapa(page: Page) {
  await page.waitForTimeout(2200);
  return mapa(page).screenshot({ animations: 'disabled' });
}

/** Cambia de rol con el menú de la barra lateral (Prevención = funcionario, Campo, Ciudadanía = publico). */
async function cambiarRol(page: Page, nombre: 'Prevención' | 'Campo' | 'Ciudadanía') {
  const boton = page.getByRole('button', { name: /Cambiar de rol/ }).filter({ visible: true });
  if (!(await boton.count())) await page.getByRole('button', { name: /(Abrir|Cerrar o abrir) barra lateral/ }).filter({ visible: true }).first().click();
  await boton.first().click();
  await page.getByRole('menuitemradio', { name: new RegExp(`^${nombre}`) }).click();
  await expect(page.getByRole('button', { name: new RegExp(`Rol activo: ${nombre}`) }).first()).toBeAttached();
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
    // En el chat (la barra lateral, oculta a 800 px, también lista la pregunta como título de la conversación).
    await expect(page.getByRole('region', { name: 'Asistente' }).getByText(/crític/i).first()).toBeVisible();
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
    await expect(chatRegion(page)).toContainText(String(ind.meta.criticos_antes));
    await expect(chatRegion(page)).toContainText(String(ind.meta.criticos_despues));
  });

  test('¿qué pasa si llueve 47 mm?: zonas en alerta en tarjeta y mapa', async ({ page }) => {
    const antes = await fotoMapa(page);
    await preguntar(page, PREGUNTAS.lluvia47);
    await expect(page.getByText('Lluvia de 47 mm/h')).toBeVisible();
    await expect(chatRegion(page)).toContainText(/igualan o superan su umbral/);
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
    const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), boton.first().click()]);
    expect(descarga.suggestedFilename()).toMatch(/\.xml$/);
    const xml = await (await import('node:fs/promises')).readFile(await descarga.path(), 'utf8');
    expect(xml).toContain('urn:oasis:names:tc:emergency:cap:1.2');
    // La exportación usa la lluvia real de Open-Meteo (no los 47 mm de la pregunta): con lluvia sobre el umbral trae
    // un bloque <info> por zona; sin ninguna zona en alerta, una <note> que lo dice. Nunca un mensaje vacío sin explicar.
    if (!/<info>/.test(xml)) expect(xml).toMatch(/<note>Ninguna zona supera su umbral de lluvia[^<]*<\/note>/);
    await expect(page.getByText('La alerta CAP usa la lluvia real de ahora')).toBeVisible();
  });

  test('comando /alerta-cap', async ({ page }) => {
    await abrir(page, 'funcionario');
    const [descarga] = await Promise.all([page.waitForEvent('download', { timeout: 20_000 }), preguntar(page, '/alerta-cap')]);
    expect(descarga.suggestedFilename()).toMatch(/^alerta-cap.*\.xml$/);
    expect(await (await import('node:fs/promises')).readFile(await descarga.path(), 'utf8')).toContain('urn:oasis:names:tc:emergency:cap:1.2');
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
      let cuerpo = await r.text().catch(() => '');
      // El historial guarda lo que escribió el propio usuario («/inmueble INM-00352»): eso no es una fuga.
      // Se revisa todo lo demás de la conversación (respuestas del asistente, paneles, título).
      if (new URL(r.url()).pathname.startsWith('/api/conversaciones')) {
        try {
          const j = JSON.parse(cuerpo);
          const sinUsuario = (c: { titulo?: string; mensajes?: { role: string }[] }) => ({ ...c, titulo: undefined, mensajes: c.mensajes?.filter((x) => x.role !== 'user') });
          cuerpo = JSON.stringify(Array.isArray(j) ? j.map(sinUsuario) : sinUsuario(j));
        } catch { /* no es JSON: se revisa tal cual */ }
      }
      const m = cuerpo.match(RE_ID);
      if (m) fugas.push(`${new URL(r.url()).pathname} → ${m[0]}`);
    });
    await abrir(page, 'publico');
    await expect(page.getByRole('button', { name: PREGUNTAS.inmueble })).toHaveCount(0);

    const preguntas = [...Object.values(PREGUNTAS), '¿Hasta dónde llega si se derrumba la ladera?', '¿Hasta dónde llega si se incendia la zona de Villa Linda?',
      '¿Mi barrio está en riesgo?', 'Mi barrio San Isidro', '/calidad', '/inmueble INM-00352'];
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
    await expect(page.getByText('Datos protegidos').first()).toBeVisible(); // aviso de privacidad del INM
    expect(pedidas.filter((u) => /\/api\/inmuebles|\/assets\/inmuebles-/.test(u)), 'el rol público no debe pedir inmuebles').toEqual([]);
    expect([...new Set(fugas)], 'respuestas de la API con ids de vivienda u hogar en rol público').toEqual([]);
  });

  test('pasar de funcionario a público borra el inmueble de la pantalla', async ({ page }) => {
    await abrir(page, 'funcionario');
    await preguntar(page, PREGUNTAS.inmueble);
    await expect(chatRegion(page)).toContainText('INM-00352');
    await cambiarRol(page, 'Ciudadanía');
    await expect(page.getByRole('heading', { name: BIENVENIDA.publico })).toBeVisible();
    expect((await page.locator('body').innerText()).match(RE_ID)).toBeNull();
    // Tampoco se ofrece la lista priorizada (ni en el encabezado ni en la bienvenida)
    await expect(page.getByRole('button', { name: /Lista priorizada/ })).toHaveCount(0);
  });

  test('el rol elegido se conserva al recargar', async ({ page }) => {
    await abrir(page, 'funcionario');
    await cambiarRol(page, 'Ciudadanía');
    await page.reload();
    await expect(page.getByRole('heading', { name: BIENVENIDA.publico })).toBeVisible();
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

test.describe('voz sin modelos', () => {
  test('«Dictar por voz» y «Escuchar la respuesta» deshabilitados, con explicación', async ({ page }) => {
    await abrir(page, 'funcionario');
    const mic = chatRegion(page).getByRole('button', { name: 'Dictar por voz (no disponible)' });
    await expect(mic).toBeVisible();
    await expect(mic).toBeDisabled();
    await mic.locator('xpath=..').hover();
    await expect(page.getByRole('tooltip').filter({ hasText: /no está disponible/ }).first()).toBeVisible();
    await preguntar(page, PREGUNTAS.meta);
    await preguntar(page, PREGUNTAS.sanIsidro);
    const escuchar = chatRegion(page).getByRole('button', { name: 'Escuchar la respuesta' }).first();
    await expect(escuchar, 'botón en las respuestas anteriores').toBeVisible();
    await expect(escuchar).toBeDisabled();
    await expect(entrada(page), 'escribir sigue funcionando').toBeEnabled();
  });
});

test.describe('menú colapsado accesible', () => {
  test('cada botón del riel tiene nombre y el riel está en español', async ({ page }) => {
    await abrir(page, 'funcionario');
    const alternar = page.getByRole('button', { name: /(Abrir|Cerrar o abrir) barra lateral/ }).filter({ visible: true }).first();
    if (await page.getByRole('button', { name: 'Buscar conversaciones', exact: true }).filter({ visible: true }).count()) {
      const ancho = await page.locator('[data-slot="sidebar-container"]').first().boundingBox();
      if (ancho && ancho.width > 100) await alternar.click(); // colapsar
    }
    const lista = page.locator('[data-sidebar="menu-button"]').filter({ visible: true });
    await expect.poll(() => lista.count()).toBeGreaterThanOrEqual(4); // nueva, buscar, Configuración y rol
    const sinNombre = await lista.evaluateAll((bs) => bs.filter((b) => !(b.getAttribute('aria-label') || b.textContent || '').trim()).length);
    expect(sinNombre, 'botones del menú sin nombre accesible').toBe(0);
    for (const v of ['Nueva conversación', 'Buscar conversaciones', 'Configuración']) await expect(page.getByRole('button', { name: v, exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Toggle Sidebar' })).toHaveCount(0);
  });
});

test.describe('comandos «/» y calidad', () => {
  test('al escribir / aparece la lista de comandos', async ({ page }) => {
    await abrir(page, 'funcionario');
    await entrada(page).fill('/');
    for (const c of ['calidad', 'alerta-cap', 'zona', 'lluvia']) await expect(page.getByRole('option', { name: new RegExp(c) }).first()).toBeVisible();
  });

  test('/calidad muestra 142 hallazgos y 94,5 %', async ({ page }) => {
    await abrir(page, 'funcionario');
    await preguntar(page, '/calidad');
    await expect(chatRegion(page)).toContainText('142');
    await expect(chatRegion(page)).toContainText(/94,5/);
  });
});

test.describe('rol campo', () => {
  test('bienvenida de campo y «qué reviso» sin datos de hogares', async ({ page }) => {
    const fugas: string[] = [];
    page.on('response', async (r: Response) => {
      if (!r.url().includes('/api/')) return;
      const m = (await r.text().catch(() => '')).match(/HOG-\d+|"(id_hogar|grupo_sisben|tenencia|telefono\w*)"/);
      if (m) fugas.push(`${new URL(r.url()).pathname} → ${m[0]}`);
    });
    await abrir(page, 'campo');
    for (const q of ['¿Qué visito hoy en ZD-01?', '¿Qué reviso en INM-00532?']) {
      await expect(page.getByRole('button', { name: q }).first()).toBeVisible();
    }
    await preguntar(page, '¿Qué visito hoy en ZD-01?');
    await preguntar(page, '¿Qué reviso en INM-00532?');
    await expect(chatRegion(page)).toContainText('INM-00532');
    expect((await page.locator('body').innerText())).not.toMatch(/HOG-\d+|SISB[EÉ]N [A-D]\d*|Arriendo|Propia/);
    expect([...new Set(fugas)]).toEqual([]);
  });
});

test.describe('tarjeta de propagación', () => {
  for (const rol of ['funcionario', 'publico'] as const) {
    test(`ZI-01: el histórico trae los números de la API (${rol})`, async ({ page }) => {
      const api = await (await page.request.get('/api/propagacion?zona=ZI-01', { headers: { 'X-Rol': rol } })).json();
      const h = api.historico;
      expect(h.eventos, 'la API debe traer eventos históricos').toBeGreaterThan(0);
      await abrir(page, rol);
      await preguntar(page, PREGUNTAS.desborde);
      const linea = chatRegion(page).getByText(/Histórico:/).first();
      await expect(linea, 'falta la línea del histórico en la tarjeta').toBeVisible();
      const texto = (await linea.innerText()).replace(/\s+/g, ' ');
      const num = (v: number) => v.toLocaleString('es-CO');
      expect(texto, 'números vacíos en el histórico').not.toMatch(/:\s*eventos|promedio\s+viviendas|máximo\s*\./);
      expect(texto).toContain(`${num(h.eventos)} eventos`);
      expect(texto).toContain(`promedio ${num(h.prom_viviendas_afectadas)} viviendas`);
      expect(texto).toContain(`máximo ${num(h.max_viviendas_afectadas)}`);
    });
  }
});

// ---------------- Mapa sin red ----------------
/** Proporción de píxeles con color (zonas, grupos e íconos por nivel) en la captura del mapa; el fondo es gris o blanco. */
async function pixelesDeColor(page: Page) {
  await page.waitForTimeout(2500);
  const png = (await mapa(page).screenshot()).toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 16) { const r = d[i], v = d[i + 1], a = d[i + 2]; if (Math.max(r, v, a) - Math.min(r, v, a) > 60) n++; }
    return n / (d.length / 16);
  }, png);
}

test.describe('mapa sin red', () => {
  const escenarios = [
    { nombre: 'teselas de OSM caídas', offline: false },
    { nombre: 'navigator.onLine = false', offline: true },
  ];
  for (const e of escenarios) {
    test(`${e.nombre}: se ven zonas y grupos, sin errores en consola`, async ({ page }) => {
      const errores: string[] = [];
      const bloqueadas: string[] = [];
      page.on('console', (m) => { if (m.type() === 'error') errores.push(m.text()); });
      page.on('pageerror', (x) => errores.push(`pageerror: ${x.message}`));
      // Todo lo externo falla (como sin internet); localhost sigue respondiendo.
      await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => { bloqueadas.push(new URL(r.request().url()).host); return r.abort('internetdisconnected'); });
      const basemap: number[] = [];
      page.on('response', (r) => { if (new URL(r.url()).pathname.startsWith('/basemap/')) basemap.push(r.status()); });
      if (e.offline) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }));
      await page.goto('/app/');
      await expect(page.getByRole('heading', { name: BIENVENIDA.funcionario })).toBeVisible();
      await esperarMapa(page);
      const pct = await pixelesDeColor(page);
      test.info().annotations.push({ type: 'píxeles de color', description: `${(pct * 100).toFixed(1)} %` }, { type: 'hosts bloqueados', description: [...new Set(bloqueadas)].join(', ') || 'ninguno' });
      expect(pct, 'el mapa debe pintar zonas y grupos aunque no haya fondo').toBeGreaterThan(0.01);
      // Fondo de calles local (data/basemap): se pide a localhost y no hace falta ninguna petición externa.
      expect(basemap.filter((x) => x === 200).length, 'el fondo local /basemap/ debe servir teselas').toBeGreaterThan(0);
      expect(basemap.filter((x) => x >= 400), 'teselas locales con error').toEqual([]);
      expect([...new Set(bloqueadas)], 'peticiones externas con el fondo local').toEqual([]);
      // Con el chat también: la zona se resalta y el mapa reacciona.
      await preguntar(page, PREGUNTAS.inundacion);
      expect(await pixelesDeColor(page)).toBeGreaterThan(0.01);
      // Los «Failed to load resource» de las teselas bloqueadas son del navegador, no de la app: se reportan aparte.
      const deRed = errores.filter((x) => /Failed to load resource/.test(x));
      const propios = errores.filter((x) => !/Failed to load resource/.test(x));
      test.info().annotations.push({ type: 'errores de red del navegador', description: String(deRed.length) });
      expect(propios, 'errores en consola con la red cortada').toEqual([]);
    });
  }
});

// ---------------- Vistas: paneles sobre el mapa (paleta Ctrl/Cmd+K) y Configuración al pie de la barra ----------------
const TITULO: Record<string, RegExp> = {
  'Mapa': /Mapa de riesgo|Riesgo por zona/, 'Plan por zona': /Plan de prevención por zona/, 'Indicadores': /Indicadores|Meta/,
  'Alerta por lluvia': /Alerta por lluvia/, 'Lista priorizada': /Lista priorizada|prioriza/i, 'Calidad de datos': /Calidad/, 'Configuración': /Configuración/,
};
const CON_MAPA = new Set(['Mapa', 'Alerta por lluvia']);

async function irAVista(page: Page, nombre: string) {
  if (nombre === 'Configuración') {
    const boton = page.getByRole('button', { name: nombre, exact: true }).filter({ visible: true });
    if (!(await boton.count())) await page.getByRole('button', { name: /(Abrir|Cerrar o abrir) barra lateral/ }).filter({ visible: true }).first().click();
    await boton.first().click();
    return;
  }
  await page.keyboard.press('ControlOrMeta+k');
  const paleta = page.getByRole('dialog', { name: 'Buscar o abrir' });
  await expect(paleta).toBeVisible();
  await paleta.getByRole('combobox').fill(nombre);
  await paleta.getByRole('option', { name: new RegExp(`^${nombre}`) }).first().click();
  await expect(page.getByRole('tab', { name: new RegExp(`^${nombre}`), selected: true })).toBeVisible();
}

test.describe('vistas', () => {
  for (const rol of ['funcionario', 'publico'] as const) {
    const vistas = Object.keys(TITULO).filter((v) => rol === 'funcionario' || !['Lista priorizada', 'Configuración'].includes(v));
    test(`${rol}: cada vista abre sin errores, sin scroll horizontal${rol === 'publico' ? ' y sin inmuebles' : ''}`, async ({ page }) => {
      test.setTimeout(120_000);
      const errores: string[] = [];
      const pedidas: string[] = [];
      page.on('pageerror', (x) => errores.push(x.message));
      page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errores.push(m.text()); });
      page.on('request', (r) => pedidas.push(new URL(r.url()).pathname));
      await abrir(page, rol);
      for (const v of vistas) {
        await irAVista(page, v);
        await expect(page.getByRole('heading', { level: 1, name: TITULO[v] }).first(), `título de «${v}»`).toBeVisible();
        if (CON_MAPA.has(v)) await expect(page.getByRole('region', { name: /Mapa de zonas/ }).locator('canvas').first(), `mapa en «${v}»`).toBeVisible();
        await page.waitForTimeout(600);
        await sinScrollHorizontal(page);
        await page.screenshot({ path: test.info().outputPath(`${rol}-${v.replace(/\s+/g, '-')}.png`) });
        if (rol === 'publico') expect((await page.locator('body').innerText()).match(RE_ID)?.[0] ?? null, `id visible en «${v}»`).toBeNull();
      }
      if (rol === 'publico') {
        await expect(page.getByRole('button', { name: /Lista priorizada/ })).toHaveCount(0);
        await page.keyboard.press('ControlOrMeta+k');
        await page.getByRole('dialog', { name: 'Buscar o abrir' }).getByRole('combobox').fill('Lista priorizada');
        await expect(page.getByRole('option', { name: /^Lista priorizada/ }), 'la paleta tampoco la ofrece').toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('button', { name: 'Configuración', exact: true }), 'Ciudadanía no ve Configuración (ni su pestaña de base de conocimiento)').toHaveCount(0);
        await expect(page.getByRole('tab', { name: /Base de conocimiento/ })).toHaveCount(0);
        expect(pedidas.filter((u) => /^\/api\/(inmuebles|hogares|servicios|kb)|\/assets\/inmuebles-/.test(u))).toEqual([]);
      }
      expect(errores).toEqual([]);
    });
  }
});

// ---------------- Divisor arrastrable entre panel y mapa ----------------
test.describe('divisor del panel', () => {
  const casos = [
    { vista: 'Asistente', clave: 'asistente', min: 320, max: 760 },
    { vista: 'Alerta por lluvia', clave: 'lluvia', min: 320, max: 760 },
    { vista: 'Mapa', clave: 'mapa', min: 280, max: 640 },
  ];
  for (const c of casos) {
    test(`${c.vista}: arrastrar, persistir, teclado y restablecer`, async ({ page }) => {
      await abrir(page, 'funcionario');
      if (c.vista !== 'Asistente') await irAVista(page, c.vista);
      // Mapa y lluvia abren en la ventana amplia (modal): su divisor es el de adentro, no el del chat que queda detrás.
      const raiz = c.vista === 'Asistente' ? page.locator('main') : page.locator('[data-paneles]');
      const div = raiz.getByRole('separator', { name: /Ancho/ }).filter({ visible: true }).first();
      await expect(div).toBeVisible();
      // Tras recargar, el divisor puede volver a montarse entre la comprobación y la medida: se espera a tener caja.
      const x = async () => {
        let b = await div.boundingBox();
        await expect.poll(async () => (b = await div.boundingBox()) !== null, { message: 'el divisor debe tener caja' }).toBe(true);
        return b!.x + b!.width / 2;
      };
      const guardado = () => page.evaluate((k) => localStorage.getItem(k), `tp:ancho-panel:${c.clave}`);
      const scrollPegado = async () => {
        await sinScrollHorizontal(page);
        // Los paneles flotan sobre el mapa con margen: su scroll es propio (no cuenta para el borde de la pantalla).
        const bordes = await page.evaluate(() => [...document.querySelectorAll('.scroll-fino')].filter((e) => (e as HTMLElement).offsetParent && !e.closest('[data-paneles]') && !e.closest('[data-sidebar]')).map((e) => Math.round(e.getBoundingClientRect().right)));
        if (bordes.length) expect(Math.max(...bordes), 'el scroll debe quedar pegado al borde derecho').toBeGreaterThanOrEqual(await page.evaluate(() => window.innerWidth) - 1);
      };

      const x0 = await x();
      await scrollPegado();
      // Mismos límites que useAnchoPanel: tope = el mapa conserva min(360 px, 40 %) del grid y el panel no pasa del
      // máximo de la vista; piso = min(mínimo de la vista, ancho al empezar el gesto, tope).
      const { izq, total } = await div.evaluate((el) => { const g = el.parentElement!.parentElement!.getBoundingClientRect(); return { izq: g.left, total: g.width }; });
      const tope = izq + Math.min(c.max, total - Math.min(360, total * 0.4));
      const limitar = (v: number, desde: number) => Math.max(izq + Math.min(c.min, desde - izq, tope - izq), Math.min(v, tope));
      const arrastrar = async (dx: number) => {
        const b = (await div.boundingBox())!;
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await page.mouse.down();
        await page.mouse.move(b.x + b.width / 2 + dx / 2, b.y + b.height / 2, { steps: 4 });
        await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 4 });
        await page.mouse.up();
      };
      // Bajo el mínimo (800 px): un arrastre corto avanza lo arrastrado, no salta al mínimo.
      if (x0 - izq < c.min) {
        await arrastrar(10);
        expect(Math.abs((await x()) - limitar(x0 + 10, x0)), 'arrastre de 10 px bajo el mínimo no debe saltar').toBeLessThanOrEqual(2);
        await div.dblclick();
        expect(Math.abs((await x()) - x0)).toBeLessThanOrEqual(2);
      }
      // Arrastrar
      const d = page.viewportSize()!.width >= 1200 ? 120 : 60;
      await arrastrar(d);
      const x1 = await x();
      const piso = izq + Math.min(c.min, x0 - izq, tope - izq);
      const esperado = limitar(x0 + d, x0);
      expect(Math.abs(x1 - esperado), `el divisor debe moverse ${d} px (tope ${Math.round(tope - izq)} px)`).toBeLessThanOrEqual(3);
      test.info().annotations.push({ type: 'divisor', description: `inicio ${Math.round(x0 - izq)} px, mínimo ${Math.round(piso - izq)}, tope ${Math.round(tope - izq)}${esperado !== x0 + d ? ' (limitado)' : ''}` });
      expect(Number(await guardado())).toBeGreaterThan(0);
      await expect(div).toHaveAttribute('aria-valuenow', String(await guardado()));
      await scrollPegado();

      // Persiste al recargar
      await page.reload();
      await expect(page.getByRole('heading', { name: BIENVENIDA.funcionario }).or(page.getByRole('heading', { level: 1 })).first()).toBeVisible();
      if (c.vista !== 'Asistente') await irAVista(page, c.vista);
      await expect(div).toBeVisible();
      expect(Math.abs((await x()) - x1), 'el ancho debe persistir al recargar').toBeLessThanOrEqual(2);

      // Teclado: flecha derecha = +16 px, Enter restablece
      await div.focus();
      await page.keyboard.press('ArrowLeft');
      expect(Math.abs((await x()) - limitar(x1 - 16, x1)), 'flecha izquierda = −16 px').toBeLessThanOrEqual(2);
      await page.keyboard.press('Enter');
      expect(Math.abs((await x()) - x0), 'Enter restablece').toBeLessThanOrEqual(2);
      expect(await guardado()).toBeNull();

      // Doble clic restablece
      await div.focus();
      await page.keyboard.press('Shift+ArrowRight');
      expect(Math.abs((await x()) - limitar(x0 + 64, x0)), 'Shift+flecha = +64 px').toBeLessThanOrEqual(2);
      await div.dblclick();
      expect(Math.abs((await x()) - x0), 'doble clic restablece').toBeLessThanOrEqual(2);
      expect(await guardado()).toBeNull();
      await scrollPegado();
    });
  }
});

test.describe('base de conocimiento (pestaña de Configuración)', () => {
  test('Prevención: lista documentos y abre uno', async ({ page }) => {
    await abrir(page, 'funcionario');
    await expect(page.getByRole('button', { name: 'Base de conocimiento', exact: true }), 'ya no es vista de la barra').toHaveCount(0);
    await irAVista(page, 'Configuración');
    await expect(page.getByRole('tab', { name: /Servicios/ })).toBeVisible();
    await page.getByRole('tab', { name: /Base de conocimiento/ }).click();
    await expect(page.getByRole('tab', { name: /Base de conocimiento/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(/Ley 1523/).first()).toBeVisible();
    await page.getByText(/Ley 1523/).first().click();
    const panel = page.getByRole('tabpanel', { name: 'Base de conocimiento' });
    await expect(panel.getByText('server/ia/docs/ley1523.txt')).toBeVisible(); // ficha del documento abierto
    await expect(panel.getByText(/Preparación: Es el conjunto de acciones/).first()).toBeVisible(); // y su texto
    await sinScrollHorizontal(page);
    await page.screenshot({ path: test.info().outputPath(`kb-${page.viewportSize()!.width}.png`) });
  });

  test('Campo tampoco ve la base de conocimiento', async ({ page }) => {
    await abrir(page, 'campo');
    await page.getByRole('button', { name: /(Abrir|Cerrar o abrir) barra lateral/ }).filter({ visible: true }).first().click().catch(() => {});
    await expect(page.getByRole('button', { name: 'Configuración', exact: true })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /Base de conocimiento/ })).toHaveCount(0);
  });
});
