// Login en la interfaz (/app/login): clave temporal → cambio → app con el rol de la sesión; «Usuarios» solo para admin.
import { test, expect, type Page } from '@playwright/test';
import { ADMIN, CON_LOGIN, sesionAdmin, crearUsuario } from '../utiles';

test.skip(!CON_LOGIN, 'requiere el servidor de la suite (admin de prueba)');

async function ingresar(page: Page, usuario: string, clave: string) {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.abort());
  await page.goto('/login');
  await expect(page).toHaveURL(/\/app\/login$/);
  await page.getByLabel('Usuario').fill(usuario);
  await page.getByLabel('Contraseña', { exact: true }).fill(clave);
  await page.getByRole('button', { name: 'Ingresar' }).click();
}

test('credenciales malas muestran el error y no entran', async ({ page }) => {
  await ingresar(page, 'no-existe-ui', 'clave-que-no-sirve-1');
  await expect(page.getByRole('alert')).toContainText(/incorrectos/);
  await expect(page).toHaveURL(/\/app\/login$/);
});

test('Prevención: clave temporal → cambio → entra a la app sin «Usuarios»', async ({ page }, info) => {
  const admin = await sesionAdmin(info.project.use.baseURL!);
  const u = await crearUsuario(admin, 'prevencion', 'qa-ui');
  await admin.ctx.dispose();
  const errores: string[] = [];
  page.on('pageerror', (x) => errores.push(x.message));

  await ingresar(page, u.usuario, u.temporal);
  await expect(page.getByText('Cambie su contraseña')).toBeVisible();
  await page.getByLabel('Clave temporal').fill(u.temporal);
  await page.getByLabel(/Contraseña nueva/).fill('clave-ui-e2e-0004');
  await page.getByLabel('Repita la contraseña nueva').fill('clave-ui-e2e-0004');
  await page.getByRole('button', { name: 'Guardar y entrar' }).click();

  await expect(page.getByRole('heading', { name: '¿Qué quiere revisar hoy?' })).toBeVisible();
  await expect(page).toHaveURL(/\/app\/?$/);
  const config = page.getByRole('button', { name: 'Configuración', exact: true }).filter({ visible: true });
  if (!(await config.count())) await page.getByRole('button', { name: /(Abrir|Cerrar o abrir) barra lateral/ }).filter({ visible: true }).first().click();
  await expect(config.first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Usuarios', exact: true })).toHaveCount(0);
  expect(errores).toEqual([]);
});

test('admin: ve «Usuarios» con la lista y la auditoría, sin claves', async ({ page }, info) => {
  const s = await sesionAdmin(info.project.use.baseURL!); // asegura que la clave temporal ya se cambió
  await s.ctx.dispose();
  await ingresar(page, ADMIN.usuario, ADMIN.clave);
  await expect(page.getByRole('heading', { name: '¿Qué quiere revisar hoy?' })).toBeVisible();
  const boton = page.getByRole('button', { name: 'Usuarios', exact: true }).filter({ visible: true });
  if (!(await boton.count())) await page.getByRole('button', { name: /(Abrir|Cerrar o abrir) barra lateral/ }).filter({ visible: true }).first().click();
  await boton.first().click();
  await expect(page.getByRole('heading', { level: 1, name: /Usuarios/ }).first()).toBeVisible();
  await expect(page.getByText(ADMIN.usuario).first()).toBeVisible();
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(ancho, 'sin scroll horizontal').toBeLessThanOrEqual(1);
  expect(await page.locator('body').innerText()).not.toMatch(/clave-admin|clave-temporal|scrypt/);
  await page.screenshot({ path: info.outputPath(`usuarios-${page.viewportSize()!.width}.png`) });
});
