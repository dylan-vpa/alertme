// Configuración → Agente: el flujo en un lienzo con nodos y ramas (LienzoFlujo). Con el servidor de la suite
// (AGENTE_ARCHIVO temporal), así que guardar no toca los flujos de este equipo.
import { test, expect, type Page } from '@playwright/test';

async function abrirAgente(page: Page, flujo = 'Alerta por lluvia') {
  await page.addInitScript(() => { try { if (!sessionStorage.getItem('tp-init')) { localStorage.setItem('rol', 'funcionario'); sessionStorage.setItem('tp-init', '1'); } } catch {} });
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/app/');
  await irAgente(page, flujo);
}

async function irAgente(page: Page, flujo = 'Alerta por lluvia') {
  const conf = page.getByRole('button', { name: 'Configuración', exact: true }).filter({ visible: true });
  if (!(await conf.count())) await page.getByRole('button', { name: /(Abrir|Cerrar o abrir) barra lateral/ }).filter({ visible: true }).first().click();
  await conf.first().click();
  await page.getByRole('tab', { name: 'Agente' }).click();
  await page.getByRole('list', { name: 'Flujos' }).getByRole('button', { name: new RegExp(`^${flujo}`) }).click();
}

const lienzo = (page: Page) => page.locator('[data-lienzo-flujo]');
const nodo = (page: Page, id: string) => lienzo(page).locator(`.react-flow__node[data-id="${id}"]`);

test.describe('lienzo de flujos del agente', () => {
  test('muestra los bloques con sus ramas y abre el editor al tocar un bloque', async ({ page }) => {
    await abrirAgente(page);
    await expect(lienzo(page)).toBeVisible();
    await expect(nodo(page, 'inicio')).toContainText('Inicio');
    await expect(nodo(page, 'condiciones')).toContainText('Condiciones');
    await expect(nodo(page, 'paso-enviar')).toBeAttached();
    await expect(nodo(page, 'fin-no')).toContainText('Fin: no se avisa');
    await expect(lienzo(page).getByText('no se cumplen')).toBeAttached();
    await expect(lienzo(page).getByText('a quién', { exact: true })).toBeAttached();
    await nodo(page, 'condiciones').click();
    const hoja = page.getByRole('dialog', { name: 'Condiciones' });
    await expect(hoja).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(hoja).toHaveCount(0);
    // Al cerrar, el foco vuelve al bloque que abrió el editor.
    await expect(nodo(page, 'condiciones')).toBeFocused();
    // Teclado: Enter sobre un bloque enfocado abre su editor.
    await nodo(page, 'inicio').focus();
    await expect(nodo(page, 'inicio')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Cuándo se revisa' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('quitar y agregar un paso, saltarlo y guardar; la posición de un bloque se recuerda', async ({ page }, info) => {
    // Las dos resoluciones corren a la vez contra el mismo servidor: cada una edita un flujo distinto (si no, el
    // servidor detecta con razón que «otra persona guardó» y rechaza el segundo guardado).
    const flujo = info.project.name === 'compacto-800' ? 'Priorización de visitas de campo' : 'Alerta por lluvia';
    await abrirAgente(page, flujo);
    await nodo(page, 'paso-redactar').getByRole('button', { name: /^Quitar el paso/ }).click();
    await expect(nodo(page, 'paso-redactar')).toHaveCount(0);
    await expect(page.getByText('cambios sin guardar')).toBeVisible();
    await lienzo(page).getByRole('button', { name: 'Agregar paso' }).click();
    await page.getByRole('menuitem', { name: 'Redactar el borrador' }).click();
    await expect(page.getByRole('dialog', { name: 'Redactar el borrador' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(nodo(page, 'paso-redactar')).toBeAttached();
    // Volver a agregarlo con su configuración por defecto puede dejar el flujo igual al guardado; si no, se descarta.
    const descartar = page.getByRole('button', { name: 'Descartar' });
    if (await descartar.count()) await descartar.click();
    await expect(page.getByText('cambios sin guardar')).toHaveCount(0);
    // Activar o saltar el paso desde el lienzo y guardar como versión nueva (las dos resoluciones comparten servidor:
    // se invierte lo que haya).
    const interruptor = nodo(page, 'paso-redactar').getByRole('switch');
    const estaba = await interruptor.getAttribute('aria-checked');
    await interruptor.click();
    await expect(interruptor).toHaveAttribute('aria-checked', estaba === 'true' ? 'false' : 'true');
    await expect(nodo(page, 'paso-redactar')).toContainText(estaba === 'true' ? 'Se salta' : 'Activo');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText(/Guardado como versión \d+/)).toBeVisible();

    // Arrastrar un bloque y recargar: queda donde se dejó.
    const antes = (await nodo(page, 'inicio').boundingBox())!;
    await page.mouse.move(antes.x + 40, antes.y + 20);
    await page.mouse.down();
    await page.mouse.move(antes.x + 140, antes.y + 60, { steps: 8 });
    await page.mouse.up();
    const transformada = await nodo(page, 'inicio').evaluate((el) => (el as HTMLElement).style.transform);
    await page.reload();
    await irAgente(page, flujo);
    await expect.poll(() => nodo(page, 'inicio').evaluate((el) => (el as HTMLElement).style.transform)).toBe(transformada);
  });

  test('vista de lista y pantalla completa', async ({ page }) => {
    await abrirAgente(page);
    await lienzo(page).getByRole('button', { name: 'Pantalla completa' }).click();
    await expect(page.getByRole('region', { name: 'Lienzo del flujo en pantalla completa' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('region', { name: 'Lienzo del flujo en pantalla completa' })).toHaveCount(0);
    await page.getByRole('radio', { name: 'Lista' }).click();
    await expect(page.getByRole('list', { name: /^Pasos del flujo/ })).toBeVisible();
    await expect(lienzo(page)).toHaveCount(0);
    await page.getByRole('radio', { name: 'Lienzo' }).click();
    await expect(lienzo(page)).toBeVisible();
  });
});
