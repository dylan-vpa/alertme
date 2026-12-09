// Pruebas de API: una por endpoint de contrato/CONTRATO.md (detalle en docs/api.md).
// Corren contra la instancia de pruebas (IA=off): las rutas de IA responden con origen "plantilla".
import { test, expect } from '@playwright/test';
import { H, chat, ndjson, PREGUNTAS, RE_PRIVADO } from '../utiles';

const NIVELES = ['critico', 'alto', 'medio', 'bajo'];
const MEDIDAS = ['reubicar', 'mitigar', 'vigilar', 'comunicar'];
const INM = 'INM-00352';
const ZONA = 'ZI-01';

test.describe('lectura (ambos roles)', () => {
  test('GET /api/estado', async ({ request }) => {
    const r = await request.get('/api/estado');
    expect(r.status()).toBe(200);
    expect(r.headers()['x-rol-efectivo']).toBe('publico');
    const e = await r.json();
    expect(e).toHaveProperty('ia.llm');
    expect(e).toHaveProperty('ia.embeddings');
    expect(e.modelos).toBeTruthy();
    expect(e.datos.inmuebles).toBeGreaterThan(0);
    expect(e.datos.zonas).toBe(14);
  });

  test('GET /api/zonas: GeoJSON con zonas y cauces', async ({ request }) => {
    const g = await (await request.get('/api/zonas')).json();
    expect(g.type).toBe('FeatureCollection');
    expect(g.features.length).toBeGreaterThan(0);
    const ids = new Set(g.features.map((f: any) => f.properties?.id_zona).filter(Boolean));
    expect(ids.size).toBe(14);
    expect(g.features.some((f: any) => /LineString/.test(f.geometry?.type))).toBe(true); // cauces
    expect(JSON.stringify(g)).not.toMatch(RE_PRIVADO);
  });

  test('GET /api/indicadores', async ({ request }) => {
    const i = await (await request.get('/api/indicadores')).json();
    for (const n of NIVELES) {
      expect(i.por_nivel[n]).toEqual(expect.objectContaining({ inmuebles: expect.any(Number), personas: expect.any(Number) }));
      expect(i.por_nivel_post[n]).toBeTruthy();
    }
    expect(i.criticos_vulnerables).toEqual(expect.objectContaining({ menores_5: expect.any(Number), adultos_mayores: expect.any(Number), discapacidad: expect.any(Number) }));
    expect(i.meta.criticos_antes).toBe(i.por_nivel.critico.inmuebles);
    expect(i.meta.criticos_despues).toBe(i.por_nivel_post.critico.inmuebles);
    expect(i.meta.criticos_despues).toBeLessThan(i.meta.criticos_antes);
    expect(Array.isArray(i.calidad_datos)).toBe(true);
  });

  test('GET /api/plan: ZonaPlan[] ordenado', async ({ request }) => {
    const p = await (await request.get('/api/plan')).json();
    expect(p).toHaveLength(14);
    p.forEach((z: any, k: number) => {
      expect(z.orden).toBe(k + 1);
      expect(MEDIDAS).toContain(z.medida_principal);
      expect(z.regla).toBeTruthy();
      expect(z.criticos_post).toBeLessThanOrEqual(z.criticos);
      expect(typeof z.costo_total_cop).toBe('number');
      for (const m of z.medidas) expect(MEDIDAS).toContain(m.medida);
    });
    expect(JSON.stringify(p)).not.toMatch(RE_PRIVADO);
  });

  test('GET /api/modelo', async ({ request }) => {
    const m = await (await request.get('/api/modelo')).json();
    expect(m.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(m.pesos).toBeTruthy();
    for (const n of NIVELES) expect(m.rangos[n]).toHaveLength(2);
    expect(m.descripcion).toBeTruthy();
  });

  for (const por of ['zona', 'barrio']) {
    test(`GET /api/agregados?por=${por}`, async ({ request }) => {
      const a = await (await request.get(`/api/agregados?por=${por}`)).json();
      expect(a.length).toBeGreaterThan(0);
      for (const x of a) {
        expect(x).toEqual(expect.objectContaining({ clave: expect.any(String), inmuebles: expect.any(Number), personas: expect.any(Number) }));
        for (const n of NIVELES) expect(typeof x.por_nivel[n]).toBe('number');
      }
      expect(JSON.stringify(a)).not.toMatch(RE_PRIVADO);
    });
  }

  test('GET /api/agregados?por=otro → 400', async ({ request }) => {
    const r = await request.get('/api/agregados?por=inmueble');
    expect(r.status()).toBe(400);
    expect((await r.json()).error).toBeTruthy();
  });
});

test.describe('inmuebles (solo funcionario)', () => {
  test('GET /api/inmuebles: 403 al público, lista al funcionario', async ({ request }) => {
    expect((await request.get('/api/inmuebles')).status()).toBe(403);
    expect((await request.get('/api/inmuebles', { headers: { 'X-Rol': 'cualquiera' } })).status()).toBe(403);
    const xs = await (await request.get('/api/inmuebles', { headers: H('funcionario') })).json();
    expect(xs.length).toBeGreaterThan(100);
    xs.slice(0, 50).forEach((x: any, k: number) => {
      expect(x.posicion).toBe(k + 1);
      expect(x.puntaje).toBeGreaterThanOrEqual(0);
      expect(x.puntaje).toBeLessThanOrEqual(100);
      expect(NIVELES).toContain(x.nivel);
      expect(x).not.toHaveProperty('hogares');
    });
  });

  test('GET /api/inmuebles con filtros', async ({ request }) => {
    const xs = await (await request.get('/api/inmuebles?zona=zi-01&nivel=critico', { headers: H('funcionario') })).json();
    expect(xs.length).toBeGreaterThan(0);
    for (const x of xs) { expect(x.id_zona).toBe('ZI-01'); expect(x.nivel).toBe('critico'); }
    const t = await (await request.get('/api/inmuebles?tipo=deslizamiento', { headers: H('funcionario') })).json();
    for (const x of t) expect(x.tipo_amenaza).toBe('deslizamiento');
    expect((await request.get('/api/inmuebles?nivel=altisimo', { headers: H('funcionario') })).status()).toBe(400);
  });

  test('GET /api/inmuebles/:id: hogares sin teléfono', async ({ request }) => {
    expect((await request.get(`/api/inmuebles/${INM}`)).status()).toBe(403);
    const x = await (await request.get(`/api/inmuebles/${INM}`, { headers: H('funcionario') })).json();
    expect(x.id_inmueble).toBe(INM);
    expect(x.nivel).toBe('critico');
    expect(x.contribuciones.length).toBeGreaterThan(0);
    for (const k of ['amenaza', 'vuln_fisica', 'vuln_social', 'exposicion']) expect(x.componentes[k]).toBeGreaterThanOrEqual(0);
    expect(x.hogares.length).toBeGreaterThan(0);
    for (const h of x.hogares) { expect(h).not.toHaveProperty('telefono'); expect(h).not.toHaveProperty('telefono_enmascarado'); }
    expect((await request.get('/api/inmuebles/INM-99999', { headers: H('funcionario') })).status()).toBe(404);
  });
});

test.describe('propagación', () => {
  test('GET /api/propagacion funcionario: completa', async ({ request }) => {
    const ps = await (await request.get('/api/propagacion', { headers: H('funcionario') })).json();
    expect(ps.length).toBe(14);
    const p = await (await request.get(`/api/propagacion?zona=${ZONA}`, { headers: H('funcionario') })).json();
    expect(p.id_zona).toBe(ZONA);
    expect(p.origen.tipo).toBe('punto_desborde');
    expect(p.expuestas.length).toBeGreaterThan(0);
    expect(p.geojson.type).toBe('FeatureCollection');
    expect(p.corta_la_cadena).toBeTruthy();
    expect((await request.get('/api/propagacion?zona=ZX-99', { headers: H('funcionario') })).status()).toBe(404);
  });

  test('GET /api/propagacion público: sin viviendas en ninguna zona', async ({ request }) => {
    const ps = await (await request.get('/api/propagacion')).json();
    expect(ps.length).toBe(14);
    for (const p of ps) {
      expect(p).not.toHaveProperty('expuestas');
      expect(p.origen).not.toHaveProperty('ids');
      for (const f of p.geojson?.features ?? []) {
        expect(['origen', 'cauce', 'area']).toContain(f.properties?.tipo);
        if (f.geometry.type === 'Point') expect(f.properties.tipo).toBe('origen');
      }
    }
    expect(JSON.stringify(ps)).not.toMatch(RE_PRIVADO);
  });
});

test.describe('alertas', () => {
  test('GET /api/alertas/lluvia', async ({ request }) => {
    const a = await (await request.get('/api/alertas/lluvia?fecha_hora=2026-09-20%2013:00')).json();
    expect(a.length).toBeGreaterThan(0);
    for (const x of a) expect(x).toEqual(expect.objectContaining({ id_zona: expect.any(String), en_alerta: expect.any(Boolean) }));
    expect(a.some((x: any) => x.en_alerta)).toBe(true);
    for (const x of a.filter((x: any) => x.umbral !== null)) expect(x.en_alerta).toBe(x.lluvia_mm_h >= x.umbral);
  });

  test('GET /api/alertas/lluvia/cap: CAP 1.2 válido', async ({ request }) => {
    const r = await request.get('/api/alertas/lluvia/cap?fecha_hora=2026-09-20%2013:00');
    expect(r.status()).toBe(200);
    expect(r.headers()['content-type']).toContain('application/xml');
    const xml = await r.text();
    const n = Number(r.headers()['x-cap-zonas-en-alerta']);
    expect(n).toBeGreaterThan(0);
    expect(xml).toContain('<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">');
    for (const t of ['identifier', 'sender', 'sent', 'status', 'msgType', 'scope']) expect(xml).toMatch(new RegExp(`<${t}>[^<]+</${t}>`));
    expect(xml.match(/<info>/g)).toHaveLength(n);
    expect(xml).toMatch(/<sent>\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d<\/sent>/); // CAP no admite Z
    // Orden de los elementos de <info> que exige el esquema
    const orden = ['language', 'category', 'event', 'urgency', 'severity', 'certainty', 'effective', 'senderName', 'headline', 'description', 'instruction', 'area'];
    const info = xml.slice(xml.indexOf('<info>'), xml.indexOf('</info>'));
    const pos = orden.map((t) => info.indexOf(`<${t}>`));
    expect(pos.every((p) => p >= 0)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    // Polígono cerrado de pares lat,lon
    for (const [, pol] of xml.matchAll(/<polygon>([^<]+)<\/polygon>/g)) {
      const pares = pol.trim().split(/\s+/);
      expect(pares.length).toBeGreaterThanOrEqual(4);
      expect(pares[0]).toBe(pares.at(-1));
      const [lat, lon] = pares[0].split(',').map(Number);
      expect(lat).toBeGreaterThan(10); expect(lat).toBeLessThan(12); expect(lon).toBeLessThan(-74);
    }
    expect(xml).not.toMatch(RE_PRIVADO);
  });

  test('GET /api/alertas/lluvia/cap?zona=: una zona, 404 si no existe', async ({ request }) => {
    const r = await request.get('/api/alertas/lluvia/cap?zona=ZI-06');
    expect(r.status()).toBe(200);
    expect(await r.text()).toContain('ZI-06');
    expect((await request.get('/api/alertas/lluvia/cap?zona=ZX-99')).status()).toBe(404);
  });

  test('POST /api/notificaciones/simular: solo con consentimiento', async ({ request }) => {
    expect((await request.post('/api/notificaciones/simular', { data: { id_zona: ZONA } })).status()).toBe(403);
    const r = await request.post('/api/notificaciones/simular', { headers: H('funcionario'), data: { id_zona: ZONA } });
    expect(r.status()).toBe(200);
    const n = await r.json();
    expect(n.simulado).toBe(true);
    expect(n.enviados).toBeGreaterThan(0);
    expect(n.omitidos_sin_consentimiento).toBeGreaterThan(0);
    const porCanal = Object.values(n.canales as Record<string, number>).reduce((a, b) => a + b, 0);
    expect(porCanal).toBe(n.enviados);
    expect((await request.post('/api/notificaciones/simular', { headers: H('funcionario'), data: {} })).status()).toBe(400);
    expect((await request.post('/api/notificaciones/simular', { headers: H('funcionario'), data: { id_zona: 'ZX-99' } })).status()).toBe(404);
  });
});

test.describe('IA (NDJSON)', () => {
  const ruta = [
    { ruta: '/api/ia/explicar', cuerpo: { id_inmueble: INM }, soloFuncionario: true },
    { ruta: '/api/ia/plan-zona', cuerpo: { id_zona: ZONA }, soloFuncionario: true },
    { ruta: '/api/ia/ficha-familia', cuerpo: { id_inmueble: INM }, soloFuncionario: true },
    { ruta: '/api/ia/preguntar', cuerpo: { pregunta: '¿Cuántas personas están en riesgo crítico en Las Garzas?' }, soloFuncionario: false },
  ];
  for (const c of ruta) {
    test(`POST ${c.ruta}`, async ({ request }) => {
      if (c.soloFuncionario) expect((await request.post(c.ruta, { data: c.cuerpo })).status()).toBe(403);
      const r = await request.post(c.ruta, { headers: H('funcionario'), data: c.cuerpo, timeout: 120_000 });
      expect(r.status()).toBe(200);
      expect(r.headers()['content-type']).toContain('application/x-ndjson');
      const ev = ndjson(await r.text());
      expect(ev[0].tipo).toBe('fuentes');
      expect(ev.at(-1).tipo).toBe('fin');
      expect(['qvac', 'cache', 'plantilla']).toContain(ev.at(-1).origen);
      expect(ev.filter((e) => e.tipo === 'texto').map((e) => e.t).join('').length).toBeGreaterThan(40);
    });
  }

  test('rutas de IA: 400/404 con datos inválidos', async ({ request }) => {
    expect((await request.post('/api/ia/explicar', { headers: H('funcionario'), data: { id_inmueble: 'INM-99999' } })).status()).toBe(404);
    expect((await request.post('/api/ia/plan-zona', { headers: H('funcionario'), data: { id_zona: 'ZX-99' } })).status()).toBe(404);
    expect((await request.post('/api/ia/preguntar', { data: { pregunta: '  ' } })).status()).toBe(400);
    expect((await request.post('/api/ia/explicar', { headers: { 'X-Rol': 'funcionario', 'Content-Type': 'application/json' }, data: Buffer.from('{malo') })).status()).toBe(400);
  });

  test('POST /api/ia/preguntar público: contexto sin inmuebles', async ({ request }) => {
    const r = await request.post('/api/ia/preguntar', { data: { pregunta: '¿Qué vivienda de San Isidro es la más crítica?' } });
    const ev = ndjson(await r.text());
    expect(ev[0].rol).toBe('publico');
    expect(JSON.stringify(ev)).not.toMatch(RE_PRIVADO);
  });
});

test.describe('POST /api/chat (enrutador de intenciones)', () => {
  const casos = [
    { q: PREGUNTAS.inundacion, intencion: 'filtrar', accion: 'filtrar', tarjeta: 'zonas' },
    { q: PREGUNTAS.inmueble, intencion: 'inmueble', accion: 'inmueble', tarjeta: 'inmueble' },
    { q: PREGUNTAS.sanIsidro, intencion: 'zona', accion: 'zona', tarjeta: 'plan' },
    { q: PREGUNTAS.meta, intencion: 'indicadores', accion: 'general', tarjeta: 'indicadores' },
    { q: PREGUNTAS.lluvia47, intencion: 'lluvia', accion: 'lluvia', tarjeta: 'lluvia' },
    { q: PREGUNTAS.desborde, intencion: 'propagacion', accion: 'propagacion', tarjeta: 'propagacion' },
  ];
  for (const c of casos) {
    test(`funcionario: «${c.q}»`, async ({ request }) => {
      const r = await chat(request, 'funcionario', c.q);
      expect(r.status).toBe(200);
      expect(r.inicio.intencion).toBe(c.intencion);
      expect(r.accion?.tipo).toBe(c.accion);
      expect(r.tarjeta?.tipo).toBe(c.tarjeta);
      expect(r.texto.length).toBeGreaterThan(20);
      expect(r.fin.origen).toBeTruthy();
    });
  }

  test('San Isidro apunta a ZI-01 en plan y propagación', async ({ request }) => {
    expect((await chat(request, 'funcionario', PREGUNTAS.sanIsidro)).accion.id_zona).toBe('ZI-01');
    expect((await chat(request, 'funcionario', PREGUNTAS.desborde)).accion.id_zona).toBe('ZI-01');
  });

  test('47 mm: zonas en alerta = umbral ≤ 47', async ({ request }) => {
    const plan = await (await request.get('/api/plan')).json();
    const esperadas = plan.filter((z: any) => z.umbral_lluvia_mm_h !== null && z.umbral_lluvia_mm_h <= 47).map((z: any) => z.id_zona).sort();
    const r = await chat(request, 'funcionario', PREGUNTAS.lluvia47);
    expect(r.accion.mm).toBe(47);
    expect([...r.accion.zonas_en_alerta].sort()).toEqual(esperadas);
  });

  test('público: un inmueble concreto da aviso de privacidad', async ({ request }) => {
    const r = await chat(request, 'publico', PREGUNTAS.inmueble);
    expect(r.tarjeta.tipo).toBe('aviso_privacidad');
    expect(r.accion).toBeUndefined();
    expect(r.fin.origen).toBe('privacidad');
  });

  // Ley 1581: ninguna respuesta del chat al rol público puede llevar ids, coordenadas ni hogares.
  const publicas = [
    ...Object.values(PREGUNTAS),
    '¿Hasta dónde llega si se derrumba la ladera?',
    '¿Hasta dónde llega si se incendia la zona de Villa Linda?',
    '¿Qué pasa si se desborda Las Garzas?',
    'zonas de ladera', 'muéstrame los incendios', 'qué viviendas de Alto Bonito están en riesgo crítico',
  ];
  for (const q of publicas) {
    test(`público sin datos de viviendas: «${q}»`, async ({ request }) => {
      const r = await chat(request, 'publico', q);
      expect(r.status).toBe(200);
      const fugas = [...new Set(r.cuerpo.match(/INM-\d{3,5}|HOG-\d+/g) ?? [])];
      expect(fugas, `ids de vivienda u hogar en la respuesta pública: ${fugas.slice(0, 5).join(', ')}`).toEqual([]);
      expect(r.cuerpo).not.toMatch(/"(id_inmueble|id_hogar|expuestas|telefono\w*)"/);
      if (r.accion?.geojson) {
        const tipos = r.accion.geojson.features.map((f: any) => f.properties?.tipo);
        expect(tipos.filter((t: string) => !['origen', 'cauce', 'area'].includes(t)), 'features de vivienda en el geojson público').toEqual([]);
      }
    });
  }

  test('400 sin mensaje de usuario', async ({ request }) => {
    expect((await request.post('/api/chat', { data: { messages: [] } })).status()).toBe(400);
  });
});

test('método no permitido / ruta inexistente', async ({ request }) => {
  expect((await request.delete('/api/plan')).status()).toBe(405);
  expect((await request.get('/api/no-existe')).status()).toBe(404);
});
