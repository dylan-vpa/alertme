// Landing pública (/): buscador por barrio con datos reales del sample, alerta simulada, inscripción simulada y
// privacidad (Ley 1581): la página nunca pide inmuebles ni hogares y no muestra ids INM-/HOG-.
import { test, expect } from '@playwright/test';

const RE_ID = /INM-\d{3,5}|HOG-\d+/;

test('landing: buscar un barrio muestra solo agregados, alerta y qué hacer', async ({ page }) => {
  const pedidas: string[] = [];
  page.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) pedidas.push(u.pathname); });
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('¿Su dirección está en riesgo?');
  // La web pública no enlaza a la app interna por ningún lado: vive en su propio subdominio (APP_HOST).
  const enlaces = await page.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href') ?? ''));
  expect(enlaces.filter((h) => /^\/(app|login)(\/|$)/.test(h))).toEqual([]);
  await expect(page.getByText(/Iniciar sesión|Soy funcionario/)).toHaveCount(0);

  await page.getByRole('tab', { name: 'Mi barrio' }).click();
  const caja = page.locator('#top').getByRole('combobox', { name: 'Barrio' });
  await caja.fill('garz');
  await expect(page.getByRole('listbox', { name: 'Barrios del territorio' }).getByRole('option', { name: /Las Garzas/ })).toBeVisible();
  await caja.press('Enter');
  const res = page.locator('#resultado');
  await expect(res.getByRole('heading', { name: 'Las Garzas' })).toBeVisible();
  await expect(res).toContainText('de 82 viviendas tienen riesgo alto o muy alto');
  await res.getByLabel('Simular la lluvia más fuerte del mes').check();
  await expect(res.getByText('En alerta').first()).toBeVisible();
  await res.getByRole('tab', { name: 'Después' }).click();
  await expect(res.getByRole('tabpanel')).toContainText('No vuelva a la casa');
  await expect(res.getByRole('link', { name: /UNGRD/ }).first()).toHaveAttribute('href', /gestiondelriesgo\.gov\.co/);

  // La localidad se llena sola con el barrio elegido.
  await expect(page.locator('output').first()).toHaveText('Norte');

  // Dirección: cualquier dirección de la ciudad se ubica con el mapa de calles local; nunca inventa una ubicación.
  await page.getByRole('tab', { name: 'Mi dirección' }).click();
  const dir = page.getByLabel('Dirección o lugar de Barranquilla');
  await dir.fill('Calle 999 # 3-20');
  await dir.press('Enter');
  await expect(page.getByText(/No encontramos la Calle 999 en el mapa de calles/)).toBeVisible();
  await dir.fill('Calle 60');
  await dir.press('Enter');
  await expect(page.getByText(/Encontramos la Calle 60, pero es larga/)).toBeVisible();
  // Una dirección dentro de una zona: pin en el mapa, exposición del punto y la ficha de la zona.
  await dir.fill('cl 35 no 43 10');
  await dir.press('Enter');
  await expect(page.locator('#punto-resumen')).toContainText('dentro de una zona de amenaza alta por inundación');
  await expect(page.getByRole('img', { name: 'Punto consultado: Calle 35 con Carrera 43' })).toBeVisible();
  await expect(res.getByRole('heading', { name: 'Está dentro de una zona de amenaza alta por inundación' })).toBeVisible();
  await expect(res.getByRole('heading', { name: 'Inundación El Carmen - El Centro' })).toBeVisible();
  // Una dirección fuera de las zonas de la demo: lo dice y no muestra ninguna ficha de zona.
  await dir.fill('Calle 72 # 46-30');
  await dir.press('Enter');
  await expect(page.locator('#punto-resumen')).toContainText('fuera de las zonas de amenaza');
  await expect(res.getByRole('heading', { name: 'Inundación El Carmen - El Centro' })).toHaveCount(0);
  // La dirección viaja en el cuerpo (POST), no en la URL.
  expect(pedidas.some((p) => p === '/api/publico/direccion')).toBe(true);

  // Filtro de amenaza: abre «qué hacer» de esa amenaza.
  await page.getByRole('tab', { name: 'Mi barrio' }).click();
  await page.getByText('Deslizamiento', { exact: true }).first().click();
  const caja2 = page.locator('#top').getByRole('combobox', { name: 'Barrio' });
  await caja2.fill('Loma Verde');
  await caja2.press('Enter');
  await expect(res.getByRole('heading', { name: 'Loma Verde' })).toBeVisible();

  expect(await page.locator('body').innerText()).not.toMatch(RE_ID);
  expect(pedidas.filter((p) => /\/api\/(inmuebles|hogares|servicios)/.test(p))).toEqual([]);

  // Ley 1581: el mapa público solo tiene zonas; ningún punto de vivienda.
  const mapa = page.getByRole('region', { name: 'Mapa de zonas de amenaza', exact: true });
  await expect(mapa).toHaveAttribute('data-inmuebles', '0');
  await expect(page.getByText(/no es un sitio oficial/).first()).toBeVisible();
});

test('landing: inscripción a alertas exige consentimiento y nunca muestra el número completo', async ({ page }) => {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/#alertas');
  const form = page.locator('#alertas');
  await form.getByLabel('Barrio', { exact: true }).selectOption('Puerto Nuevo');
  await form.getByText('SMS', { exact: true }).click();
  await form.getByLabel('Celular').fill('3001234567');
  await form.getByRole('button', { name: 'Quiero recibir alertas' }).click();
  await expect(form.getByRole('alert')).toContainText('aceptar el tratamiento');
  await form.getByRole('checkbox', { name: /Autorizo/ }).check();
  await form.getByRole('button', { name: 'Quiero recibir alertas' }).click();
  // Inscripción real (tarea 3): queda en la base local de esta corrida (NOTIF_DB temporal) y cada aviso lo aprueba una persona.
  await expect(form.getByRole('status')).toContainText('quedó inscrito');
  await expect(form.getByRole('status')).toContainText('lo aprueba una persona');
  await expect(form.getByRole('status')).toContainText('300*****67');
  expect(await form.innerText()).not.toContain('3001234567');
});

test('landing: inscripción desde la dirección buscada (queda la cuadra, no la casa)', async ({ page }) => {
  await page.route(/tile.openstreetmap.org/, (r) => r.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Calle 35 # 43-10' }).click();
  await expect(page.locator('#punto-resumen')).toContainText('dentro de una zona');
  await page.getByRole('link', { name: 'Recibir alertas aquí' }).click();
  const form = page.locator('#alertas');
  await expect(form).toContainText('Calle 35 con Carrera 43');
  await expect(form.getByLabel('Barrio', { exact: true })).toHaveCount(0);
  await form.getByText('SMS', { exact: true }).click();
  await form.getByLabel('Celular').fill('3007654321');
  await form.getByRole('checkbox', { name: /Autorizo/ }).check();
  await form.getByRole('button', { name: 'Quiero recibir alertas' }).click();
  await expect(form.getByRole('status')).toContainText('quedó inscrito');
  await expect(form.getByRole('status')).toContainText('Calle 35 con Carrera 43');
  expect(await form.innerText()).not.toContain('3007654321');
  // Prevención lo ve en el panel de Ciudadanía, con el teléfono enmascarado; el público no.
  const lista = await page.request.get('/api/ciudadania/inscripciones', { headers: { 'X-Rol': 'funcionario' } });
  const j = await lista.json();
  const fila = j.inscripciones.find((f: { referencia: string | null }) => f.referencia === 'Calle 35 con Carrera 43');
  expect(fila.telefono).toBe('300*****21');
  expect(fila.exposicion).toBe('dentro_alta');
  expect((await page.request.get('/api/ciudadania/inscripciones')).status()).toBe(403);
});

test('la app interna sigue en /app/', async ({ page }) => {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/app/');
  await expect(page).toHaveTitle(/App/);
  await expect(page.getByRole('combobox', { name: 'Barrio' })).toHaveCount(0); // no es la landing
});

test('landing: asistente «¿Qué hago ahora?» y calculadora de preparación', async ({ page }) => {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/#que-hago');
  const qa = page.locator('#que-hago');
  await qa.getByRole('button', { name: /^Deslizamiento/ }).click();
  await qa.getByRole('button', { name: /^Está pasando ahora/ }).click();
  await qa.getByRole('button', { name: /^No/ }).click();
  await expect(qa.getByRole('heading', { name: 'Esto es lo que debe hacer' })).toBeVisible();
  await expect(qa.getByRole('link', { name: /llame al 123/ })).toHaveAttribute('href', 'tel:123');
  await expect(qa).toContainText('Aléjese de la ladera');

  const prep = page.locator('#preparacion');
  await expect(prep.locator('output')).toHaveText('0 %');
  await prep.getByText('Punto de encuentro', { exact: true }).click();
  await prep.getByText('Ruta de salida', { exact: true }).click();
  await prep.getByText('Mochila de emergencia', { exact: true }).click();
  await expect(prep.locator('output')).toHaveText('50 %');
});

test('landing: servicios ciudadanos y reporte anónimo con radicado', async ({ page }) => {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/');
  const serv = page.locator('#servicios');
  await expect(serv.getByRole('link')).toHaveCount(4);
  await serv.getByRole('link', { name: /Reportar una situación de riesgo/ }).click();
  const rep = page.locator('#reportar');
  await rep.getByRole('button', { name: 'Enviar reporte' }).click();
  await expect(rep.getByRole('alert')).toContainText('barrio');
  await rep.getByLabel('¿En qué barrio?').selectOption('Loma Verde');
  await rep.getByLabel('Grietas en el terreno o en muros').check();
  await rep.getByLabel(/Cuéntenos más/).fill('Grieta nueva en la calle; mi celular 3011234567');
  await rep.getByRole('button', { name: 'Enviar reporte' }).click();
  const ok = rep.getByRole('status');
  await expect(ok).toContainText('Reporte recibido');
  const radicado = (await ok.locator('p.font-mono').innerText()).trim();
  expect(radicado).toMatch(/^TP-\d{4}-\d{5}$/);
  await rep.getByRole('button', { name: 'Consultar' }).click();
  await expect(rep).toContainText('pendiente de revisión por el equipo de prevención');
  expect(await rep.innerText()).not.toContain('3011234567');
});

test('landing: AlertMe, tema claro/oscuro compartido (localStorage «tema») y footer completo', async ({ page }) => {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page).toHaveTitle(/AlertMe/);
  await expect(page.getByRole('link', { name: 'AlertMe, inicio' }).first()).toBeVisible();
  await expect(page.locator('body')).not.toContainText('Territorio Previene');
  await expect(page.locator('body')).not.toContainText(/QVAC|IA local|sin internet/i);
  const html = page.locator('html');
  await expect(html).not.toHaveClass(/dark/);
  await page.getByRole('button', { name: 'Cambiar a modo oscuro' }).first().click();
  await expect(html).toHaveClass(/dark/);
  expect(await page.evaluate(() => localStorage.getItem('tema'))).toBe('oscuro');
  await page.reload();
  await expect(html).toHaveClass(/dark/);
  // Footer: emergencias, fuentes oficiales y aviso de demo.
  const pie = page.locator('footer');
  await expect(pie.getByRole('link', { name: /123/ })).toHaveAttribute('href', 'tel:123');
  await expect(pie.getByRole('link', { name: /Bomberos 119/ })).toHaveAttribute('href', 'tel:119');
  for (const f of ['UNGRD', 'IDEAM', 'SGC', 'IGAC']) await expect(pie.getByRole('link', { name: new RegExp(f) }).first()).toHaveAttribute('href', /^https:\/\//);
  await expect(pie).toContainText('no es un sitio oficial');
  await pie.getByRole('button', { name: /Modo oscuro/ }).click();
  await expect(html).not.toHaveClass(/dark/);
});

test('landing: accesible sin mouse (lista de zonas, flechas en pestañas, foco en alertas, sin robo de foco)', async ({ page }) => {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/');
  // Al cargar, el foco no salta al asistente.
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
  // Lista de zonas: abre la misma ficha que tocar el mapa.
  const lista = page.getByLabel('¿Prefiere una lista? Elija una zona de amenaza');
  const valor = await lista.locator('option').nth(1).getAttribute('value');
  await lista.selectOption(valor!);
  await expect(page.locator('#resultado-titulo')).toBeVisible();
  // Pestañas Antes/Durante/Después con flechas.
  await page.getByRole('tab', { name: 'Antes' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Durante' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Durante' })).toBeFocused();
  // Recibir alertas lleva el foco al encabezado de la sección.
  await page.getByRole('button', { name: /Recibir alertas de est/ }).click();
  await expect(page.locator('#alertas-t')).toBeFocused();
});
