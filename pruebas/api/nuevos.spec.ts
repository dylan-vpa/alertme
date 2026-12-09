// Funciones que entraron con 56c4fe7 / 615d393: voz con QVAC (sin modelos → 503), estado de QVAC en /api/servicios
// sin secretos, OCR solo PNG/JPG/BMP, y reportes ciudadanos anónimos con radicado (archivo temporal de la suite).
import { test, expect } from '@playwright/test';
import { H, FABRIC_TOKEN, CON_LOGIN, sesionAdmin } from '../utiles';

const F = H('funcionario');

test.describe('voz (QVAC, sin modelos descargados)', () => {
  test('estado: transcribir y hablar no disponibles, con motivo', async ({ request }) => {
    for (const rol of ['funcionario', 'campo', 'publico'] as const) {
      const r = await request.get('/api/voz/estado', { headers: H(rol) });
      expect(r.status(), rol).toBe(200);
      const e = await r.json();
      expect(e.transcribir.disponible).toBe(false);
      expect(e.hablar.disponible).toBe(false);
      expect(typeof e.transcribir.motivo).toBe('string');
      expect(e.privacidad).toMatch(/no se guarda/);
    }
  });

  test('transcribir y hablar → 503 {disponible:false}; hablar sin texto → 400', async ({ request }) => {
    const wav = Buffer.alloc(44 + 3200);
    wav.write('RIFF', 0); wav.write('WAVE', 8);
    const t = await request.post('/api/voz/transcribir', { headers: { ...F, 'Content-Type': 'audio/wav' }, data: wav });
    expect(t.status()).toBe(503);
    expect(await t.json()).toEqual(expect.objectContaining({ disponible: false, motivo: expect.any(String) }));
    const h = await request.post('/api/voz/hablar', { headers: H('publico'), data: { texto: 'Alerta de prueba', uso: 'alerta' } });
    expect(h.status()).toBe(503);
    expect((await h.json()).disponible).toBe(false);
    expect((await request.post('/api/voz/hablar', { headers: F, data: { texto: '  ' } })).status()).toBe(400);
  });

  test('con sesión, la voz también exige X-CSRF', async ({}, info) => {
    test.skip(!CON_LOGIN);
    const s = await sesionAdmin(info.project.use.baseURL!);
    try {
      expect((await s.ctx.post('/api/voz/hablar', { data: { texto: 'hola' } })).status()).toBe(403);
      expect((await s.ctx.post('/api/voz/hablar', { headers: { 'X-CSRF': s.csrf }, data: { texto: 'hola' } })).status()).toBe(503);
    } finally { await s.ctx.dispose(); }
  });
});

test.describe('QVAC en /api/servicios', () => {
  test('inferencia 100 % local, nodo y modelos; el token de Fabric nunca sale', async ({ request }) => {
    const r = await request.get('/api/servicios', { headers: F });
    expect(r.status()).toBe(200);
    const txt = await r.text();
    expect(txt, 'token de Fabric expuesto').not.toContain(FABRIC_TOKEN);
    const s = JSON.parse(txt);
    const ia = s.ia ?? s.qvac ?? Object.values(s).find((v: any) => v && typeof v === 'object' && 'inferencia' in v);
    expect(ia, 'sección con inferencia').toBeTruthy();
    expect(ia.inferencia).toEqual(expect.objectContaining({ proveedor: 'local', texto: '100 % QVAC local', url_configurada: true, token_configurado: true }));
    expect(ia.nodo).toEqual(expect.objectContaining({ p2p: 'apagado' }));
    expect(Array.isArray(ia.modelos) && ia.modelos.length).toBeGreaterThanOrEqual(3);
    for (const m of ia.modelos) expect(m.estado, m.id).toMatch(/^(no_descargado|no_cargado|cargando|listo|error|apagado)$/);
    expect(txt, 'sin rutas de disco').not.toMatch(/[A-Z]:\\\\|\/home\/|\.cache\/qvac/i);
    const tok = ia.variables?.find((v: any) => v.nombre === 'QVAC_FABRIC_TOKEN');
    expect(tok).toEqual({ nombre: 'QVAC_FABRIC_TOKEN', configurada: true });
  });

  test('servicios sigue cerrado a campo y público', async ({ request }) => {
    for (const rol of ['campo', 'publico'] as const) expect((await request.get('/api/servicios', { headers: H(rol) })).status(), rol).toBe(403);
  });
});

test.describe('OCR: formatos de imagen', () => {
  const conv = (request: any, nombre: string) =>
    request.post('/api/kb/convertir', { headers: F, data: { archivo: { nombre, base64: Buffer.from('xxxx').toString('base64') } } });
  test('WEBP y TIFF → 415 con mensaje; PNG/JPG/BMP → 415 solo por falta de OCR', async ({ request }) => {
    for (const n of ['foto.webp', 'foto.tiff', 'foto.tif']) {
      const r = await conv(request, n);
      expect(r.status(), n).toBe(415);
    }
    for (const n of ['foto.png', 'foto.jpg', 'foto.jpeg', 'foto.bmp']) {
      const r = await conv(request, n);
      expect([415, 503], n).toContain(r.status());
      expect((await r.json()).error ?? '', n).toMatch(/OCR|QVAC|modelo|imagen/i);
    }
  });
});

test.describe('reportes ciudadanos (landing)', () => {
  test('tipos, reporte anónimo con radicado, consulta y privacidad', async ({ request }) => {
    const tipos = await (await request.get('/api/publico/reportes/tipos')).json();
    expect(tipos.map((t: any) => t.id)).toEqual(expect.arrayContaining(['arroyo_tapado', 'grieta', 'otro']));

    expect((await request.post('/api/publico/reportes', { data: { barrio: 'No existe', tipo: 'grieta' } })).status()).toBe(400);
    expect((await request.post('/api/publico/reportes', { data: { barrio: 'Las Garzas', tipo: 'volcan' } })).status()).toBe(400);
    expect((await request.post('/api/publico/reportes', { data: { barrio: 'Las Garzas', tipo: 'otro', descripcion: 'x'.repeat(401) } })).status()).toBe(400);

    const r = await request.post('/api/publico/reportes', { data: { barrio: 'las garzas', tipo: 'arroyo_tapado', descripcion: 'Arroyo tapado. Llamar al 300 123 4567 o qa@correo.co' } });
    expect(r.status()).toBe(201);
    const g = await r.json();
    expect(g).toEqual(expect.objectContaining({ radicado: expect.stringMatching(/^TP-\d{4}-\d{5}$/), barrio: 'Las Garzas', tipo: 'arroyo_tapado', estado: 'recibido' }));
    expect(JSON.stringify(g), 'la respuesta no devuelve el texto libre').not.toContain('Arroyo tapado.');

    const c = await request.get(`/api/publico/reportes/${g.radicado.toLowerCase()}`);
    expect(c.status()).toBe(200);
    const cj = await c.json();
    expect(cj.radicado).toBe(g.radicado);
    expect(cj.descripcion).toBeUndefined();
    expect((await request.get('/api/publico/reportes/TP-1999-99999')).status()).toBe(404);

    expect((await request.get('/api/reportes')).status(), 'sin rol').toBe(403);
    expect((await request.get('/api/reportes', { headers: H('publico') })).status()).toBe(403);
    const lista = await (await request.get('/api/reportes', { headers: F })).json();
    const mio = lista.find((x: any) => x.radicado === g.radicado);
    expect(mio, 'Prevención ve el reporte').toBeTruthy();
    expect(mio.descripcion).toContain('[número omitido]');
    expect(mio.descripcion).toContain('[correo omitido]');
    expect(mio.descripcion).not.toMatch(/300 123 4567|qa@correo/);
    expect((await request.get('/api/reportes', { headers: H('campo') })).status()).toBe(200);
  });
});

test.describe('interruptor de inferencia (POST /api/ia/proveedor)', () => {
  test('403 fuera de Prevención; «local» se acepta y un valor inválido da 400', async ({ request }) => {
    for (const rol of ['campo', 'publico'] as const) {
      expect((await request.post('/api/ia/proveedor', { headers: H(rol), data: { proveedor: 'local' } })).status(), rol).toBe(403);
    }
    expect((await request.post('/api/ia/proveedor', { data: { proveedor: 'local' } })).status(), 'sin rol').toBe(403);
    expect((await request.post('/api/ia/proveedor', { headers: F, data: { proveedor: 'nube' } })).status()).toBe(400);
    const r = await request.post('/api/ia/proveedor', { headers: F, data: { proveedor: 'local' } }); // nunca se pasa a fabric: saldría a la red
    expect(r.status()).toBe(200);
    const inf = await r.json();
    expect(inf).toEqual(expect.objectContaining({ proveedor: 'local', texto: '100 % QVAC local' }));
    expect(JSON.stringify(inf)).not.toContain(FABRIC_TOKEN);
  });
});
