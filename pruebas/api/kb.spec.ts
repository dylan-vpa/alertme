// Base de conocimiento del chat (/api/kb, solo Prevención). Ciclo crear → editar → papelera con limpieza al final.
// Corre contra la instancia de pruebas (data/kb de este worktree); con TP_URL no limpia la papelera.
import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import { H, ndjson } from '../utiles';

const F = { ...H('funcionario'), 'X-Usuario': 'qa-e2e' };
const KB = path.resolve(import.meta.dirname, '..', '..', 'data', 'kb');
const marca = Date.now().toString(36);
const TOKEN = `zorbatrix${marca}`; // palabra que no existe en ningún otro documento
const creados: string[] = [];

test.describe('permisos', () => {
  const rutas: [string, string, any?][] = [
    ['get', '/api/kb'], ['get', '/api/kb/estado'], ['get', '/api/kb/registro'], ['get', '/api/kb/ley-1523-2012'],
    ['post', '/api/kb', { titulo: 'x', texto: 'x' }], ['put', '/api/kb/ley-1523-2012', { resumen: 'x' }], ['delete', '/api/kb/ley-1523-2012'], ['post', '/api/kb/reindexar'],
    ['post', '/api/kb/convertir', { archivo: { nombre: 'a.md', base64: Buffer.from('# Hola').toString('base64') } }],
  ];
  for (const rol of ['publico', 'campo'] as const) {
    test(`403 para ${rol} en todas las rutas de /api/kb`, async ({ request }) => {
      for (const [m, ruta, data] of rutas) {
        const r = await (request as any)[m](ruta, { headers: H(rol), ...(data ? { data } : {}) });
        expect(r.status(), `${m.toUpperCase()} ${ruta} (${rol})`).toBe(403);
      }
    });
  }

  test('sin X-Rol también es 403 y la ley sigue en su sitio', async ({ request }) => {
    expect((await request.get('/api/kb')).status()).toBe(403);
    expect((await request.get('/api/kb/ley-1523-2012', { headers: F })).status()).toBe(200);
  });
});

test.describe('convertir (vista previa sin guardar)', () => {
  const b64 = (t: string | Buffer) => Buffer.from(t).toString('base64');
  async function huella() { // nombres y tamaños de todo data/kb: convertir no debe tocar nada
    const out: string[] = [];
    for (const e of await fs.readdir(KB, { recursive: true, withFileTypes: true })) {
      if (e.isFile()) { const f = path.join(e.parentPath ?? (e as any).path, e.name); out.push(`${path.relative(KB, f)}:${(await fs.stat(f)).size}`); }
    }
    return out.sort();
  }

  test('markdown, CSV y HTML se convierten; imagen sin OCR → 415; nada se guarda', async ({ request }) => {
    const antes = await huella();
    const conv = async (nombre: string, contenido: string | Buffer) =>
      request.post('/api/kb/convertir', { headers: F, data: { archivo: { nombre, base64: b64(contenido) } } });

    const md = await conv('Protocolo_de_prueba.md', `# Protocolo ${TOKEN}

Evacuar por la vía alta.
`);
    expect(md.status()).toBe(200);
    const vm = await md.json();
    expect(vm).toEqual(expect.objectContaining({ markdown: expect.stringContaining(TOKEN), titulo: expect.any(String), formato: expect.any(String), caracteres: expect.any(Number), fragmentos: expect.any(Number) }));
    expect(vm.fragmentos).toBeGreaterThanOrEqual(1);
    expect(vm.caracteres).toBe(vm.markdown.length);

    const csv = await (await conv('barrios.csv', 'barrio;viviendas\nLas Garzas;82\nAlto Bonito;40\n')).json();
    expect(csv.markdown).toMatch(/\|\s*barrio\s*\|\s*viviendas\s*\|/);
    expect(csv.markdown).toContain('Las Garzas');

    const html = await (await conv('aviso.html', '<h1>Aviso</h1><p>Use <strong>la ruta</strong></p><script>alert(1)</script>')).json();
    expect(html.markdown).toMatch(/# Aviso/);
    expect(html.markdown).not.toContain('alert(1)');

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    expect((await conv('foto.png', png)).status(), 'imagen sin OCR de QVAC').toBe(415);
    expect((await conv('virus.exe', 'MZ')).status()).toBe(415);
    expect((await request.post('/api/kb/convertir', { headers: F, data: { archivo: { nombre: 'x.md' } } })).status()).toBe(400);

    expect(await huella(), 'data/kb sin cambios tras convertir').toEqual(antes);
    const busca = await (await request.get(`/api/kb?q=${TOKEN}`, { headers: F })).json();
    expect(busca.total, 'la vista previa no crea documento').toBe(0);
  });
});

test.describe('lectura', () => {
  test('GET /api/kb, filtros y estado', async ({ request }) => {
    const l = await (await request.get('/api/kb', { headers: F })).json();
    expect(l.total).toBeGreaterThanOrEqual(9);
    for (const d of l.documentos) {
      expect(d).toEqual(expect.objectContaining({ id: expect.any(String), titulo: expect.any(String), tipo: expect.any(String), visibilidad: expect.stringMatching(/^(publica|interna)$/) }));
    }
    const normas = await (await request.get('/api/kb?tipo=norma', { headers: F })).json();
    expect(normas.documentos.length).toBeGreaterThan(0);
    for (const d of normas.documentos) expect(d.tipo).toBe('norma');
    const e = await (await request.get('/api/kb/estado', { headers: F })).json();
    expect(JSON.stringify(e)).toMatch(/al_dia|indexando|esperando_modelo|solo_palabras|error/);
    const d = await (await request.get('/api/kb/ley-1523-2012', { headers: F })).json();
    expect(d.texto.length).toBeGreaterThan(1000);
    expect((await request.get('/api/kb/no-existe-qa', { headers: F })).status()).toBe(404);
  });
});

test.describe.serial('ciclo crear → editar → papelera', () => {
  let id = '';

  test('validación: 400 sin título y 415 con formato no admitido', async ({ request }) => {
    expect((await request.post('/api/kb', { headers: F, data: { texto: 'sin título' } })).status()).toBe(400);
    expect((await request.post('/api/kb', { headers: F, data: { titulo: 'x', tipo: 'inventado', texto: 'x' } })).status()).toBe(400);
    const r = await request.post('/api/kb', { headers: F, data: { titulo: `QA formato ${marca}`, archivo: { nombre: 'virus.exe', base64: Buffer.from('MZ').toString('base64') } } });
    expect(r.status()).toBe(415);
  });

  test('crear (interna por defecto)', async ({ request }) => {
    const r = await request.post('/api/kb', { headers: F, data: { titulo: `QA E2E ${marca}`, tipo: 'protocolo', fuente: 'Pruebas automáticas', resumen: 'Documento temporal de QA', texto: `# Protocolo de prueba\n\nEl procedimiento ${TOKEN} solo existe en esta prueba.` } });
    expect(r.status()).toBe(201);
    const d = await r.json();
    id = d.id ?? d.documento?.id;
    expect(id).toBeTruthy();
    creados.push(id);
    expect(d.visibilidad ?? d.documento?.visibilidad).toBe('interna');
    const g = await (await request.get(`/api/kb/${id}`, { headers: F })).json();
    expect(g.texto).toContain(TOKEN);
  });

  test('una nota interna no llega al chat público; al funcionario sí', async ({ request }) => {
    const pregunta = `¿Qué es el procedimiento ${TOKEN}?`;
    await expect.poll(async () => {
      const r = await request.post('/api/ia/preguntar', { headers: F, data: { pregunta, regenerar: true } });
      return JSON.stringify(ndjson(await r.text())[0].fuentes ?? []);
    }, { timeout: 30_000, intervals: [1000, 2000, 3000] }).toContain(id);
    const pub = await request.post('/api/ia/preguntar', { data: { pregunta, regenerar: true } });
    const cuerpo = await pub.text();
    expect(cuerpo, 'el rol público no debe ver una nota interna').not.toContain(TOKEN);
    expect(cuerpo).not.toContain(id);
    const chatPub = await request.post('/api/chat', { data: { messages: [{ id: 'u', role: 'user', parts: [{ type: 'text', text: pregunta }] }] } });
    const c = await chatPub.text();
    expect(c).not.toContain(TOKEN);
    expect(c).not.toContain(id);
  });

  test('editar: texto y metadatos, con registro de quién', async ({ request }) => {
    const r = await request.put(`/api/kb/${id}`, { headers: F, data: { resumen: 'Editado por QA', texto: `# Protocolo de prueba\n\nVersión 2 de ${TOKEN}.` } });
    expect(r.status()).toBe(200);
    const g = await (await request.get(`/api/kb/${id}`, { headers: F })).json();
    expect(g.texto).toContain('Versión 2');
    expect(g.resumen ?? g.meta?.resumen).toBe('Editado por QA');
    expect((await request.put('/api/kb/no-existe-qa', { headers: F, data: { resumen: 'x' } })).status()).toBe(404);
    const reg = (await (await request.get(`/api/kb/registro?id=${id}`, { headers: F })).json()).registro;
    expect(reg.map((x: any) => x.accion)).toEqual(['editar', 'crear']);
    for (const x of reg) expect(x.usuario).toBe('qa-e2e');
  });

  test('desactivar: el chat deja de usarlo', async ({ request }) => {
    expect((await request.put(`/api/kb/${id}`, { headers: F, data: { activo: false } })).status()).toBe(200);
    await expect.poll(async () => {
      const r = await request.post('/api/ia/preguntar', { headers: F, data: { pregunta: `¿Qué es ${TOKEN}?`, regenerar: true } });
      return JSON.stringify(ndjson(await r.text())[0].fuentes ?? []);
    }, { timeout: 30_000, intervals: [1000, 2000, 3000] }).not.toContain(id);
    expect((await (await request.get(`/api/kb/registro?id=${id}`, { headers: F })).json()).registro[0].accion).toBe('desactivar');
  });

  test('papelera: DELETE mueve el archivo y deja registro', async ({ request }) => {
    expect((await request.delete(`/api/kb/${id}`, { headers: F })).status()).toBe(200);
    expect((await request.get(`/api/kb/${id}`, { headers: F })).status()).toBe(404);
    expect((await request.delete(`/api/kb/${id}`, { headers: F })).status()).toBe(404);
    const reg = (await (await request.get(`/api/kb/registro?id=${id}`, { headers: F })).json()).registro;
    expect(reg[0].accion).toBe('eliminar');
    expect(reg[0].papelera).toMatch(new RegExp(`^_papelera/${id}--`));
    if (!process.env.TP_URL) await expect(fs.access(path.join(KB, reg[0].papelera))).resolves.toBeUndefined();
  });

  test('subir un archivo .md lo convierte y se puede borrar', async ({ request }) => {
    const md = `# Guía QA ${marca}\n\nTexto de la guía subida como archivo.`;
    const r = await request.post('/api/kb', { headers: F, data: { titulo: `QA archivo ${marca}`, tipo: 'guia', archivo: { nombre: `qa-${marca}.md`, base64: Buffer.from(md).toString('base64') } } });
    expect(r.status()).toBe(201);
    const d = await r.json();
    const idArchivo = d.id ?? d.documento?.id;
    creados.push(idArchivo);
    expect((await (await request.get(`/api/kb/${idArchivo}`, { headers: F })).json()).texto).toContain('Texto de la guía subida');
    expect((await request.delete(`/api/kb/${idArchivo}`, { headers: F })).status()).toBe(200);
  });
});

// Limpieza: lo creado no debe quedar en data/kb (ni en la papelera, los originales o el registro de este worktree).
test.afterAll(async () => {
  if (process.env.TP_URL || !creados.length) return;
  const borrar = async (dir: string) => {
    let fs_: string[] = [];
    try { fs_ = await fs.readdir(dir); } catch { return; }
    for (const f of fs_) if (creados.some((id) => f.startsWith(`${id}--`) || f.startsWith(`${id}.`))) await fs.rm(path.join(dir, f), { force: true });
  };
  await borrar(path.join(KB, '_papelera'));
  await borrar(path.join(KB, '_originales'));
  for (const id of creados) await fs.rm(path.join(KB, `${id}.md`), { force: true });
  const reg = path.join(KB, '_registro.jsonl');
  try {
    const lineas = (await fs.readFile(reg, 'utf8')).split('\n').filter((l) => l && !creados.some((id) => l.includes(`"id":"${id}"`)));
    await fs.writeFile(reg, lineas.length ? lineas.join('\n') + '\n' : '');
  } catch {}
});
