import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Accesibilidad de la landing: axe sin violaciones serias (claro, oscuro, alto contraste), menú de accesibilidad,
// teclado de punta a punta y sin scroll horizontal a 375 px con el texto «muy grande».

async function abrir(page: Page, prefs: Record<string, unknown> = {}, tema = 'claro') {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  // Solo en la primera carga: al recargar deben mandar las preferencias que guardó la persona.
  await page.addInitScript(([a, t]) => {
    if (sessionStorage.getItem('pw-prefs')) return;
    sessionStorage.setItem('pw-prefs', '1');
    localStorage.setItem('accesibilidad', JSON.stringify(a)); localStorage.setItem('tema', t as string);
  }, [prefs, tema] as const);
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function revisarAxe(page: Page) {
  // Recorre la página para que se monten las secciones que aparecen al entrar en vista.
  const alto = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < alto; y += 600) await page.evaluate((v) => scrollTo(0, v), y);
  await page.evaluate(() => scrollTo(0, 0));
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .exclude('.maplibregl-canvas').exclude('.maplibregl-ctrl-attrib').analyze();
  const serias = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serias.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
}

for (const [nombre, prefs, tema] of [['claro', {}, 'claro'], ['oscuro', {}, 'oscuro'], ['alto contraste claro', { contraste: true }, 'claro'], ['alto contraste oscuro', { contraste: true }, 'oscuro']] as const) {
  test(`accesibilidad: axe sin violaciones serias (${nombre})`, async ({ page }) => {
    test.setTimeout(90_000);
    await abrir(page, { ...prefs, quieto: true }, tema);
    await revisarAxe(page);
  });
}

test('accesibilidad: menú con teclado, preferencias guardadas y aplicadas', async ({ page }) => {
  await abrir(page);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'es-CO');
  const boton = page.getByRole('banner').getByRole('button', { name: 'Accesibilidad' });
  await boton.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('region', { name: 'Opciones de accesibilidad' });
  await expect(panel).toBeVisible();
  // Con teclado: el primer control recibe el foco al abrir; flechas para elegir el tamaño.
  await expect(panel.getByRole('radio', { name: 'Normal' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(panel.getByRole('radio', { name: 'Muy grande' })).toBeChecked();
  await expect(html).toHaveClass(/a11y-texto-muy-grande/);
  for (const n of ['Alto contraste', 'Reducir movimiento', 'Subrayar enlaces', 'Más espacio para leer']) {
    await panel.getByRole('switch', { name: new RegExp(n) }).focus();
    await page.keyboard.press('Space');
    await expect(panel.getByRole('switch', { name: new RegExp(n) })).toBeChecked();
  }
  await expect(html).toHaveClass(/a11y-contraste/);
  await expect(html).toHaveClass(/a11y-quieto/);
  await expect(html).toHaveClass(/a11y-subrayar/);
  await expect(html).toHaveClass(/a11y-espaciado/);
  // Con «Reducir movimiento» no se dibuja la lluvia.
  await expect(page.locator('canvas[aria-hidden]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(boton).toBeFocused();
  await page.reload();
  await expect(html).toHaveClass(/a11y-texto-muy-grande/);
  const guardado = await page.evaluate(() => JSON.parse(localStorage.getItem('accesibilidad')!));
  expect(guardado).toMatchObject({ texto: 'muy-grande', contraste: true, quieto: true, subrayar: true, espaciado: true });
  // Restablecer
  await boton.click();
  await panel.getByRole('button', { name: 'Restablecer' }).click();
  await expect(html).not.toHaveClass(/a11y-/);
});

test('accesibilidad: saltar al contenido y recorrido con Tab sin trampas de foco', async ({ page }) => {
  await abrir(page, { quieto: true });
  await page.keyboard.press('Tab');
  const saltar = page.getByRole('link', { name: 'Saltar al contenido' });
  await expect(saltar).toBeFocused();
  await expect(saltar).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#contenido')).toBeFocused();
  // Recorre la página con Tab: el foco siempre avanza, siempre es visible y llega al footer.
  const vistos = new Set<string>();
  let llegoAlPie = false;
  for (let i = 0; i < 260; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const e = document.activeElement as HTMLElement | null;
      if (!e || e === document.body) return null;
      const r = e.getBoundingClientRect();
      // Indicador en el propio elemento o en su contenedor inmediato (campos con anillo en la caja: focus-within).
      let marca = false;
      for (let x: HTMLElement | null = e, k = 0; x && k < 4 && !marca; x = x.parentElement, k++) {
        const c = getComputedStyle(x);
        marca = (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) || c.boxShadow !== 'none';
      }
      return { id: `${e.tagName}|${e.id}|${e.textContent?.trim().slice(0, 40)}|${Math.round(r.top + scrollY)}`, pie: !!e.closest('footer'), tam: r.width > 0 && r.height > 0, marca };
    });
    if (!info) continue;
    expect(info.tam, `foco en un elemento invisible: ${info.id}`).toBe(true);
    expect(info.marca, `foco sin indicador visible: ${info.id}`).toBe(true);
    vistos.add(info.id);
    if (info.pie) { llegoAlPie = true; break; }
  }
  expect(llegoAlPie).toBe(true);
  expect(vistos.size).toBeGreaterThan(30);
});

test('accesibilidad: leer en voz alta usa la voz del navegador en español', async ({ page }) => {
  await page.addInitScript(() => {
    const dichos: string[] = [];
    (window as unknown as { __dichos: string[] }).__dichos = dichos;
    const voz = { lang: 'es-CO', name: 'Prueba', default: true, localService: true, voiceURI: 'prueba' };
    Object.defineProperty(window, 'speechSynthesis', { value: Object.assign(new EventTarget(), {
      getVoices: () => [voz], speak: (u: { text: string }) => { dichos.push(u.text); }, cancel: () => {},
    }) });
  });
  await abrir(page, { quieto: true });
  await page.getByRole('tab', { name: /Mi barrio|Barrio/ }).click();
  await page.locator('#top').getByRole('combobox', { name: 'Barrio' }).fill('Las Garzas');
  await page.keyboard.press('Enter');
  await expect(page.locator('#resultado-titulo')).toBeVisible();
  await page.getByRole('banner').getByRole('button', { name: 'Accesibilidad' }).click();
  await page.getByRole('button', { name: 'Leer en voz alta esta parte' }).click();
  const dicho = await page.evaluate(() => (window as unknown as { __dichos: string[] }).__dichos.join(' '));
  expect(dicho).toContain('Las Garzas');
  await expect(page.getByRole('button', { name: 'Detener lectura' })).toBeVisible();
});

test('accesibilidad: sin voz en español no se ofrece leer en voz alta', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', { value: Object.assign(new EventTarget(), { getVoices: () => [{ lang: 'en-US' }], speak: () => {}, cancel: () => {} }) });
  });
  await abrir(page);
  await page.getByRole('banner').getByRole('button', { name: 'Accesibilidad' }).click();
  await expect(page.getByRole('region', { name: 'Opciones de accesibilidad' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Leer en voz alta/ })).toHaveCount(0);
});

test('accesibilidad: sin scroll horizontal a 375 px con texto muy grande (y con más espacio para leer)', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await abrir(page, { quieto: true });
  for (const prefs of [{ texto: 'muy-grande' }, { texto: 'muy-grande', espaciado: true }]) {
    await page.evaluate((a) => localStorage.setItem('accesibilidad', JSON.stringify(a)), { ...prefs, quieto: true });
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/a11y-texto-muy-grande/);
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
    expect(r.sw, JSON.stringify(prefs)).toBeLessThanOrEqual(r.cw);
    // El menú del header sigue alcanzable (nada queda recortado a la derecha).
    const menu = await page.getByRole('button', { name: /Abrir menú/ }).boundingBox();
    expect(menu!.x + menu!.width).toBeLessThanOrEqual(375);
  }
});

test('accesibilidad: sección y enlace en el footer', async ({ page }) => {
  await abrir(page);
  await expect(page.locator('footer').getByRole('link', { name: 'Accesibilidad' })).toHaveAttribute('href', '#accesibilidad');
  const sec = page.locator('#accesibilidad');
  await expect(sec).toContainText('WCAG 2.2');
  await expect(sec).toContainText('no tiene una certificación');
  await expect(sec).toContainText('Cómo reportar una barrera');
  await expect(page.locator('footer').getByRole('button', { name: 'Accesibilidad' })).toBeVisible();
});

test('accesibilidad: a 375 px con texto muy grande se ven las tres formas de buscar', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await abrir(page, { texto: 'muy-grande', quieto: true });
  const lista = page.getByRole('tablist', { name: 'Cómo quiere buscar' });
  const caja = (await lista.boundingBox())!;
  for (const n of ['Mi dirección', 'Mi barrio', 'Tocar en el mapa']) {
    const b = (await lista.getByRole('tab', { name: n }).boundingBox())!;
    expect(b.x, n).toBeGreaterThanOrEqual(caja.x - 0.5);
    expect(b.x + b.width, n).toBeLessThanOrEqual(caja.x + caja.width + 0.5);
  }
  const textos = await lista.getByRole('tab').evaluateAll((ts) => ts.map((t) => { const s = t.querySelector('span[aria-hidden]') as HTMLElement; return s.scrollWidth <= s.clientWidth + 1; }));
  expect(textos).toEqual([true, true, true]);
});
