// Pantalla de ingreso (/app/login): carga, mostrar u ocultar la contraseña, error de credenciales y sin scroll horizontal.
// No usa credenciales reales: solo prueba el camino de error (el login correcto lo cubre test/auth.test.js).
import { test, expect } from '@playwright/test';

test('login: /login lleva a /app/login; error claro, campos marcados y clave visible a pedido', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (x) => errores.push(x.message));
  await page.goto('/login');
  await expect(page).toHaveURL(/\/app\/login$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Hola de nuevo');

  const usuario = page.getByLabel('Usuario');
  const clave = page.getByLabel('Contraseña', { exact: true });
  await usuario.fill('no.existe');
  await clave.fill('clave-equivocada-123');
  await expect(clave).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Mostrar contraseña' }).click();
  await expect(clave).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Ocultar contraseña' }).click();
  await expect(clave).toHaveAttribute('type', 'password');

  await page.getByRole('button', { name: /Ingresar/ }).click();
  await expect(page.getByRole('alert')).toHaveText('Usuario o contraseña incorrectos.');
  await expect(usuario).toHaveAttribute('aria-invalid', 'true');
  await expect(page).toHaveURL(/\/app\/login$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(errores).toEqual([]);
});
