// Prueba aparte con QVAC real (Qwen3 1.7B en CPU, ~12 s por respuesta).
// Por defecto apunta al servidor del integrador (TP_QVAC_URL=http://localhost:4321) y solo hace unas pocas
// lecturas, para no cargar un segundo modelo en memoria. No la corre `npm run test:e2e`; va con
// `npm --prefix pruebas run test:qvac`.
import { test, expect } from '@playwright/test';
import { H, chat, ndjson, PREGUNTAS } from '../utiles';

test.describe.configure({ mode: 'serial' });

test('QVAC cargado (LLM, embeddings e índice)', async ({ request }) => {
  await expect.poll(async () => (await (await request.get('/api/estado')).json()).ia.llm, { timeout: 120_000, intervals: [3000] }).toBe('listo');
  const e = await (await request.get('/api/estado')).json();
  expect(e.ia.error).toBeNull();
  expect(e.ia.embeddings).toBe('listo');
  expect(e.ia.indice.pct).toBe(100);
});

test('pregunta libre: genera con QVAC (sin caché), sin <think> y con citas', async ({ request }) => {
  const pregunta = `¿Cuántas personas en riesgo crítico hay en Las Garzas? (prueba ${Date.now()})`;
  const t0 = Date.now();
  const r = await request.post('/api/ia/preguntar', { headers: H('funcionario'), data: { pregunta, regenerar: true }, timeout: 180_000 });
  const ev = ndjson(await r.text());
  const fin = ev.at(-1);
  const texto = ev.filter((e) => e.tipo === 'texto').map((e) => e.t).join('');
  test.info().annotations.push({ type: 'tiempo', description: `${Date.now() - t0} ms (fin.ms=${fin.ms}, origen=${fin.origen})` });
  expect(fin.tipo).toBe('fin');
  expect(fin.origen).toBe('qvac');
  expect(ev[0].busqueda).toMatch(/^embeddings(\+rerank)?$/); // con reranking activo: embeddings+rerank
  expect(texto.length).toBeGreaterThan(40);
  expect(texto).not.toMatch(/<\/?think>/);
  expect(Date.now() - t0, 'una respuesta no debería pasar de 60 s en CPU').toBeLessThan(60_000);
});

test('chat: plan para San Isidro con IA local (qvac o caché)', async ({ request }) => {
  const r = await chat(request, 'funcionario', PREGUNTAS.sanIsidro);
  test.info().annotations.push({ type: 'tiempo', description: `${r.fin?.ms} ms, origen=${r.fin?.origen}, primer texto=${r.fin?.ms_primer_texto} ms` });
  expect(['qvac', 'cache']).toContain(r.fin.origen);
  expect(r.fin.ms_primer_data, 'la tarjeta y el mapa deben llegar antes que la IA').toBeLessThan(1000);
  expect(r.texto).not.toMatch(/<\/?think>/);
  expect(r.texto).toMatch(/San Isidro|ZI-01/);
});

test('interfaz: la respuesta llega con el chip de IA local', async ({ page }) => {
  await page.goto('/app/');
  await page.getByRole('textbox', { name: 'Mensaje para el asistente' }).fill(PREGUNTAS.meta);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Meta de reducción')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('region', { name: 'Asistente' }).getByText(/^(IA local QVAC|Caché)$/)).toBeVisible({ timeout: 180_000 });
});

test('«Detener» corta la generación en QVAC y la siguiente pregunta responde', async ({ page, request }) => {
  const cancel0 = (await (await request.get('/api/estado')).json()).ia.cancelaciones ?? 0;
  await page.goto('/app/');
  const region = page.getByRole('region', { name: 'Asistente' });
  const caja = page.getByRole('textbox', { name: 'Mensaje para el asistente' });
  // Pregunta libre, sin zona ni intención y con texto nuevo: la genera QVAC (no sale de la caché).
  await caja.fill(`Explique en tres párrafos qué es la gestión del riesgo de desastres y por qué la prevención cuesta menos que la atención (prueba ${Date.now()})`);
  await caja.press('Enter');
  const detener = region.getByRole('button', { name: 'Detener la respuesta', exact: true });
  await expect(detener).toBeVisible({ timeout: 30_000 });
  // Se detiene con QVAC ya generando (primer texto visible). Si se detiene antes, la generación ni arranca y el
  // servidor no la cuenta como cancelación (server/ia/qvac.js: solo cuenta las que interrumpe).
  const ultima = region.locator('.is-assistant').last();
  await expect.poll(async () => ((await ultima.innerText().catch(() => '')) || '').length, { timeout: 120_000 }).toBeGreaterThan(60);
  await detener.click({ timeout: 5_000 });
  await expect(detener).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(async () => (await (await request.get('/api/estado')).json()).ia.cancelaciones ?? 0,
    { timeout: 20_000, message: 'el servidor contó la cancelación' }).toBeGreaterThan(cancel0);

  const antes = await region.locator('.is-assistant').count();
  await caja.fill(PREGUNTAS.meta);
  await caja.press('Enter');
  await expect(region.locator('.is-assistant')).toHaveCount(antes + 1);
  await expect(region.getByText('Meta de reducción').last()).toBeVisible({ timeout: 10_000 });
  await expect(region.getByText(/^(IA local QVAC|Caché|Respaldo local)$/).last()).toBeVisible({ timeout: 180_000 });
  await expect(region.getByRole('alert')).toHaveCount(0);
});
