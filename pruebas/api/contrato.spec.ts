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

  // Desde la tarea 3 no hay envíos simulados: el aviso es un borrador que aprueba una persona con sesión.
  test('POST /api/notificaciones/borrador: solo Prevención; sin ZommIA configurado dice qué falta', async ({ request }) => {
    expect((await request.post('/api/notificaciones/borrador', { data: { id_zona: ZONA, nivel: 'critico' } })).status()).toBe(403);
    const r = await request.post('/api/notificaciones/borrador', { headers: H('funcionario'), data: { id_zona: ZONA, nivel: 'critico' } });
    expect(r.status()).toBe(503);
    const j = await r.json();
    expect(j.codigo).toBe('MENSAJERIA_SIN_CONFIGURAR');
    expect(j.error).toMatch(/^Falta/);
    expect(j.faltantes).toEqual(expect.arrayContaining(['ZOMMIA_API_KEY', 'NOTIF_NUMEROS_PRUEBA']));
    expect((await request.post('/api/notificaciones/borrador', { headers: H('funcionario'), data: { id_zona: ZONA } })).status()).toBe(400);
    expect((await request.post('/api/notificaciones/borrador', { headers: H('funcionario'), data: { id_zona: 'ZX-99', nivel: 'critico' } })).status()).toBe(404);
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

// ---------------- Cifras esperadas (las que dice el pitch) ----------------
test.describe('cifras de la demo', () => {
  test('meta: 110 → 5 críticos, 91 reubicar, $34.705 M', async ({ request }) => {
    const i = await (await request.get('/api/indicadores')).json();
    expect(i.meta.criticos_antes).toBe(110);
    expect(i.meta.criticos_despues).toBe(5);
    expect(Math.round(i.meta.costo_total_cop / 1e6)).toBe(34705);
    const plan = await (await request.get('/api/plan')).json();
    const reubicar = plan.flatMap((z: any) => z.medidas).filter((m: any) => m.medida === 'reubicar').reduce((a: number, m: any) => a + m.inmuebles, 0);
    expect(reubicar).toBe(91);
    expect(Math.round(plan.reduce((a: number, z: any) => a + z.costo_total_cop, 0) / 1e6)).toBe(34705);
  });

  test('calidad: 142 hallazgos (92 errores + 50 observaciones), 94,5 %, 910 de 915', async ({ request }) => {
    const c = await (await request.get('/api/calidad')).json();
    expect(c.hallazgos).toBe(142);
    const errores = Object.entries(c.por_tipo as Record<string, any>).filter(([t]) => t !== 'observaciones').reduce((a, [, x]) => a + x.registros, 0);
    expect(errores).toBe(92);
    expect(c.por_tipo.observaciones.registros).toBe(50);
    expect(c.confiabilidad_global_pct).toBe(94.5);
    expect(c.filas_leidas.inmuebles).toBe(915);
    expect(c.impacto.validado.inmuebles).toBe(910);
    expect((await (await request.get('/api/estado')).json()).datos.inmuebles).toBe(910);
  });
});

// ---------------- /api/calidad por rol ----------------
test.describe('GET /api/calidad', () => {
  test('público: solo agregados, sin registro ni ejemplos ni INM-', async ({ request }) => {
    const r = await request.get('/api/calidad');
    expect(r.status()).toBe(200);
    const c = await r.json();
    expect(c).not.toHaveProperty('registro');
    expect(c).not.toHaveProperty('total_registro');
    for (const x of c.por_regla) expect(x).not.toHaveProperty('ejemplo');
    expect(JSON.stringify(c)).not.toMatch(RE_PRIVADO);
    for (const k of ['sin_validar', 'validado', 'diferencia']) expect(c.impacto).toHaveProperty(k);
  });

  test('funcionario: registro con filtros ?accion=&zona=', async ({ request }) => {
    const c = await (await request.get('/api/calidad', { headers: H('funcionario') })).json();
    expect(c.total_registro).toBeGreaterThan(0);
    expect(c.registro.length).toBeGreaterThan(0);
    const f = await (await request.get('/api/calidad?accion=imputado&zona=ZI-06', { headers: H('funcionario') })).json();
    for (const x of f.registro) expect(x.accion).toBe('imputado');
  });

  test('campo: registro sin la tabla hogares', async ({ request }) => {
    const c = await (await request.get('/api/calidad', { headers: H('campo') })).json();
    expect(c.registro?.length ?? 0).toBeGreaterThan(0);
    expect(c.registro.filter((x: any) => x.tabla === 'hogares')).toEqual([]);
    expect(JSON.stringify(c.registro)).not.toMatch(/HOG-\d+/);
  });
});

// ---------------- Rol campo (minimización) ----------------
test.describe('rol campo', () => {
  const C = { 'X-Rol': 'campo' };
  const PROHIBIDO = /"(hogares|id_hogar|grupo_sisben|tenencia|telefono\w*|jefe_hogar\w*|menores_5|adultos_mayores|personas_discapacidad)"|HOG-\d+/;

  test('ve inmuebles con datos físicos y conteos, nunca hogares', async ({ request }) => {
    const xs = await (await request.get('/api/inmuebles', { headers: C })).json();
    expect(xs.length).toBeGreaterThan(100);
    expect(JSON.stringify(xs.slice(0, 50))).not.toMatch(PROHIBIDO);
    const x = await (await request.get('/api/inmuebles/INM-00352', { headers: C })).json();
    expect(x.id_inmueble).toBe('INM-00352');
    expect(typeof x.num_personas).toBe('number');
    expect(typeof x.num_vulnerables).toBe('number');
    expect(JSON.stringify(x)).not.toMatch(PROHIBIDO);
  });

  test('403 en hogares, IA por inmueble y notificaciones', async ({ request }) => {
    expect((await request.get('/api/hogares', { headers: C })).status()).toBe(403);
    expect((await request.get('/api/hogares')).status()).toBe(403);
    for (const ruta of ['/api/ia/explicar', '/api/ia/ficha-familia']) expect((await request.post(ruta, { headers: C, data: { id_inmueble: 'INM-00352' } })).status()).toBe(403);
    expect((await request.post('/api/notificaciones/borrador', { headers: C, data: { id_zona: 'ZI-01', nivel: 'critico' } })).status()).toBe(403);
  });

  test('visitas: pendientes y validación del POST', async ({ request }) => {
    const p = await (await request.get('/api/visitas/pendientes?zona=ZD-01', { headers: C })).json();
    expect(p.length).toBeGreaterThan(0);
    for (const x of p) { expect(x.id_zona).toBe('ZD-01'); expect(x.motivos.length).toBeGreaterThan(0); }
    expect(JSON.stringify(p)).not.toMatch(PROHIBIDO);
    expect((await request.get('/api/visitas/pendientes')).status()).toBe(403);
    expect((await request.get('/api/visitas', { headers: C })).status()).toBe(200);
    const mal = await request.post('/api/visitas', { headers: C, data: { id_inmueble: 'INM-00352', estado_estructural: 'pésimo' } });
    expect(mal.status()).toBe(400);
  });

  for (const q of ['¿Qué reviso en INM-00532?', '¿Qué visito hoy en ZD-01?', '¿Por qué INM-00352 es crítico?', 'Visitas pendientes en San Isidro', '¿Hasta dónde llega si se derrumba la ladera?']) {
    test(`chat campo sin datos de hogares: «${q}»`, async ({ request }) => {
      const r = await chat(request, 'campo', q);
      expect(r.status).toBe(200);
      // Los conteos agregados (vulnerables_expuestos.menores_5…) sí se permiten; datos de hogar, no.
      expect(r.cuerpo.replace(/"filas_leidas":\{[^}]*\}/g, '')).not.toMatch(/"(hogares|id_hogar|grupo_sisben|tenencia|telefono\w*|jefe_hogar\w*)"|HOG-\d+/);
    });
  }
});

test('GET /api/hogares funcionario: teléfono siempre enmascarado', async ({ request }) => {
  const hs = await (await request.get('/api/hogares?inmueble=INM-00352', { headers: H('funcionario') })).json();
  expect(hs.length).toBeGreaterThan(0);
  for (const h of hs) if (h.telefono_enmascarado) expect(h.telefono_enmascarado).toMatch(/^\d{3}\*+\d{2}$/);
});

test.describe('chat: comandos «/» e intenciones nuevas', () => {
  const casos: [string, string][] = [['/calidad', 'calidad'], ['/indicadores', 'indicadores'], ['/zona ZI-01', 'zona'], ['/lluvia 47', 'lluvia'], ['/propagacion ZI-01', 'propagacion'], ['/alerta-cap', 'alerta_cap'], ['Mi barrio San Isidro', 'mi_barrio'], ['¿qué errores tenía la data?', 'calidad']];
  for (const [q, intencion] of casos) {
    test(`«${q}» → ${intencion}`, async ({ request }) => {
      const r = await chat(request, 'publico', q);
      expect(r.status).toBe(200);
      expect(r.inicio.intencion).toBe(intencion);
      expect(r.cuerpo).not.toMatch(/INM-\d{3,5}|HOG-\d+/);
    });
  }
});

test.describe('notificaciones vía ZommIA (con aprobación humana) y PWA', () => {
  for (const zona of ['ZI-01', 'ZI-06']) {
    test(`${zona}: sin llave de ZommIA no se prepara ni se envía nada, y la clave nunca aparece`, async ({ request }) => {
      const r = await request.post('/api/notificaciones/borrador', { headers: H('funcionario'), data: { id_zona: zona, nivel: 'critico' } });
      expect(r.status()).toBe(503);
      const texto = await r.text();
      expect(texto).not.toContain('clave-ficticia-de-prueba-123');
      expect(texto).not.toMatch(RE_PRIVADO);
      // Aprobar exige sesión: con el rol de la cabecera (modo demo) nunca se envía.
      expect((await request.post('/api/notificaciones/no-existe/aprobar', { headers: H('funcionario') })).status()).toBe(403);
      expect((await request.get('/api/notificaciones', { headers: H('funcionario') })).status()).toBe(403);
    });
  }

  test('manifest y service worker se sirven', async ({ request }) => {
    const m = await request.get('/manifest.webmanifest');
    expect(m.status()).toBe(200);
    const j = JSON.parse(await m.text());
    expect(j.name || j.short_name).toBeTruthy();
    expect(j.icons?.length).toBeGreaterThan(0);
    const sw = await request.get('/sw.js');
    expect(sw.status()).toBe(200);
    expect(sw.headers()['content-type']).toMatch(/javascript/);
  });
});

test.describe('GET /api/servicios (Configuración)', () => {
  test('403 para campo y público', async ({ request }) => {
    expect((await request.get('/api/servicios')).status()).toBe(403);
    expect((await request.get('/api/servicios', { headers: H('campo') })).status()).toBe(403);
  });

  test('funcionario: secciones esperadas y nunca el valor de una variable de entorno', async ({ request }) => {
    const r = await request.get('/api/servicios', { headers: H('funcionario') });
    expect(r.status()).toBe(200);
    const s = await r.json();
    for (const k of ['servidor', 'ia', 'territorio', 'adaptadores', 'notificaciones', 'cap', 'pwa']) expect(s, `falta ${k}`).toHaveProperty(k);
    // Nunca hay modo simulado: «prueba» solo envía a números autorizados (ninguno en esta corrida) y tras aprobación.
    expect(s.notificaciones.modo ?? s.notificaciones.proveedor?.modo).toBe('prueba');
    const cuerpo = JSON.stringify(s);
    // El servidor de pruebas arranca con ZOMMIA_API_KEY ficticia: no debe aparecer su valor.
    if (!process.env.TP_URL) expect(cuerpo).not.toContain('clave-ficticia-de-prueba-123');
    expect(cuerpo).not.toMatch(RE_PRIVADO);
  });
});

test.describe('cabeceras de seguridad', () => {
  for (const ruta of ['/api/estado', '/app/', '/no-existe']) {
    test(`${ruta}: no se deja incrustar, no adivina tipos y no filtra la URL`, async ({ request }) => {
      const r = await request.get(ruta);
      const h = r.headers();
      expect(h['x-content-type-options']).toBe('nosniff');
      expect(h['x-frame-options']).toBe('DENY');
      expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(h['referrer-policy']).toBe('same-origin');
      expect(h['permissions-policy']).toContain('payment=()');
    });
  }
  test('rutas con «..» no salen de la carpeta de la web ni del fondo del mapa', async ({ request }) => {
    for (const ruta of ['/%2e%2e/package.json', '/app/%2e%2e/%2e%2e/.env', '/basemap/%2e%2e/auth/auth.db']) {
      const r = await request.get(ruta);
      const cuerpo = await r.text();
      expect(cuerpo, ruta).not.toContain('"dependencies"');
      expect(cuerpo, ruta).not.toMatch(/QVAC_|SQLite format/);
    }
  });
});
