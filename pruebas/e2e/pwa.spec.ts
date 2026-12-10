// PWA en un celular emulado (Pixel 7): manifiestos de / y /app/, íconos, instalable según Chrome, service worker con el
// shell y el fondo de calles, y la consulta ciudadana sin conexión (última respuesta guardada + aviso «Sin conexión»).
import { test, expect, devices, type Page } from '@playwright/test';

const { defaultBrowserType: _, ...pixel } = devices['Pixel 7'];
test.use({ ...pixel });
// Basta una corrida: la emulación móvil reemplaza el ancho de cada proyecto.
test.beforeEach(({}, info) => test.skip(info.project.name !== 'compacto-800', 'la PWA se prueba una vez, en móvil'));

/** Ancho y alto de un PNG desde su cabecera IHDR. */
const tamanoPng = (b: Buffer) => (b.toString('ascii', 12, 16) === 'IHDR' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : []);

async function swListo(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
}

for (const [pagina, ruta, inicio, alcance] of [
  ['/', '/manifest.webmanifest', '/', '/'],
  ['/app/', '/app/manifest.webmanifest', '/app/', '/app/'],
] as const) {
  test(`pwa: manifiesto válido de ${pagina}`, async ({ page, request }) => {
    await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
    await page.goto(pagina);
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', ruta);
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/apple-touch-icon.png');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', /^#[0-9a-f]{6}$/i);

    const r = await request.get(ruta);
    expect(r.ok()).toBe(true);
    expect(r.headers()['content-type']).toContain('manifest+json');
    const m = await r.json();
    expect(m.name).toMatch(/^AlertMe/);
    expect(m.short_name.length).toBeLessThanOrEqual(12);
    expect(m.start_url).toBe(inicio);
    expect(m.scope).toBe(alcance);
    expect(m.id).toBe(inicio);
    expect(m.display).toBe('standalone');
    expect(m.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(m.background_color).toMatch(/^#[0-9a-f]{6}$/i);

    // 192 y 512 en PNG, más uno maskable; cada archivo existe y mide lo que declara.
    const png = m.icons.filter((i: { type: string }) => i.type === 'image/png');
    for (const lado of [192, 512]) expect(png.some((i: { sizes: string }) => i.sizes === `${lado}x${lado}`)).toBe(true);
    expect(png.some((i: { purpose?: string }) => i.purpose?.includes('maskable'))).toBe(true);
    for (const i of png) {
      const b = await (await request.get(i.src)).body();
      expect(tamanoPng(b)).toEqual(i.sizes.split('x').map(Number));
    }

    // Criterios de instalación de Chrome: sin errores con el service worker activo.
    await swListo(page);
    const cdp = await page.context().newCDPSession(page);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    // «in-incognito» solo dice que el contexto de Playwright es efímero; cualquier otro motivo es un fallo real.
    expect(installabilityErrors.filter((e) => e.errorId !== 'in-incognito')).toEqual([]);
    const { url } = await cdp.send('Page.getAppManifest');
    expect(new URL(url).pathname).toBe(ruta);
  });
}

test('pwa: el service worker guarda el shell, los recursos y el fondo de calles; nunca /api', async ({ page, request }) => {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/');
  await swListo(page);
  const guardado = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) urls.push(new URL(r.url).pathname);
    return { caches: await caches.keys(), urls };
  });
  expect(guardado.caches).toContain('alertme-shell-v4');
  for (const u of ['/', '/index.html', '/app/', '/app/index.html', '/manifest.webmanifest', '/icon-512.png']) expect(guardado.urls).toContain(u);
  expect(guardado.urls.some((u) => u.startsWith('/assets/') && u.endsWith('.js'))).toBe(true);
  expect(guardado.urls.some((u) => u.startsWith('/api/'))).toBe(false);

  // Fondo de calles local: solo si este equipo lo tiene (data/basemap queda fuera de git).
  const fuente = await request.get('/basemap/fuente.json');
  test.skip(!fuente.ok(), 'sin fondo de calles local en este equipo');
  await page.evaluate(() => fetch('/basemap/fuente.json'));
  await expect.poll(() => page.evaluate(async () =>
    (await (await caches.open('alertme-teselas-v1')).keys()).map((r) => new URL(r.url).pathname))).toContain('/basemap/fuente.json');
});

test('pwa: sin conexión, la consulta del barrio muestra la última respuesta y el aviso', async ({ page, context }) => {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/');
  await swListo(page);
  const buscar = async () => {
    await page.getByRole('tab', { name: 'Mi barrio' }).click();
    const caja = page.locator('#top').getByRole('combobox', { name: 'Barrio' });
    await caja.fill('Las Garzas');
    await caja.press('Enter');
    await expect(page.locator('#resultado').getByRole('heading', { name: 'Las Garzas' })).toBeVisible();
  };
  await buscar();
  await expect(page.getByTestId('aviso-sin-conexion')).toHaveCount(0);

  await context.setOffline(true);
  const nav = await page.reload();
  expect(nav?.fromServiceWorker()).toBe(true); // el shell sale del service worker
  await expect(page.getByTestId('aviso-sin-conexion')).toContainText('Sin conexión');
  await buscar();
  await expect(page.locator('#resultado')).toContainText('de 82 viviendas tienen riesgo alto o muy alto');
  await expect(page.getByTestId('aviso-sin-conexion')).toContainText('última información guardada');

  await context.setOffline(false);
  await expect(page.getByTestId('aviso-sin-conexion')).toHaveCount(0);
});
