// Regla del reto QVAC: cualquier inferencia enrutada a una API cerrada en la nube descalifica.
// Esta prueba falla si aparece un proveedor de IA en la nube en las dependencias o en el código.
// El paquete `ai` / `@ai-sdk/react` se permite solo para el streaming de la interfaz (sin modelos remotos).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PAQUETES_NUBE = /^(@ai-sdk\/(?!react$|ui-utils$|provider-utils$).+|openai|@anthropic-ai\/.*|@google\/(generative-ai|genai)|@google-cloud\/(vertexai|aiplatform)|@mistralai\/.*|cohere-ai|groq-sdk|@langchain\/.*|langchain|replicate|@huggingface\/inference|ollama|@openrouter\/.*|together-ai|@aws-sdk\/client-bedrock.*|@azure\/openai)$/;
const HOSTS_NUBE = /api\.openai\.com|api\.anthropic\.com|generativelanguage\.googleapis\.com|aiplatform\.googleapis\.com|openrouter\.ai|api\.groq\.com|api\.mistral\.ai|api\.cohere\.(ai|com)|api-inference\.huggingface\.co|api\.replicate\.com|api\.together\.xyz|bedrock-runtime|openai\.azure\.com/i;
// Funciones del paquete `ai` que llaman a un modelo (no deben usarse: la inferencia va por QVAC).
const LLAMADAS_MODELO = /\b(generateText|streamText|generateObject|streamObject|embedMany|embed)\s*\(/;

function deps(archivo) {
  const p = JSON.parse(fs.readFileSync(path.join(ROOT, archivo), 'utf8'));
  return Object.keys({ ...p.dependencies, ...p.devDependencies, ...p.optionalDependencies });
}

function archivosCodigo(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...archivosCodigo(p));
    else if (/\.(m?js|tsx?)$/.test(e.name)) out.push(p);
  }
  return out;
}

test('sin nube: ninguna dependencia de proveedores de IA en la nube', () => {
  for (const f of ['package.json', 'web/package.json']) {
    const malas = deps(f).filter((d) => PAQUETES_NUBE.test(d));
    assert.deepEqual(malas, [], `${f} tiene dependencias de IA en la nube: ${malas.join(', ')}`);
  }
});

test('sin nube: el código no llama a hosts de IA en la nube ni a modelos vía AI SDK', () => {
  const archivos = ['server', 'web/src', 'scripts'].flatMap((d) => archivosCodigo(path.join(ROOT, d)));
  assert.ok(archivos.length > 20, 'no se encontraron archivos de código');
  for (const f of archivos) {
    const txt = fs.readFileSync(f, 'utf8');
    const rel = path.relative(ROOT, f);
    assert.ok(!HOSTS_NUBE.test(txt), `${rel} menciona un host de IA en la nube`);
    if (/from ['"]ai['"]/.test(txt)) assert.ok(!LLAMADAS_MODELO.test(txt), `${rel} llama a un modelo con el AI SDK`);
  }
});

// ai@7 trae @ai-sdk/gateway como dependencia: es el cliente del AI Gateway de Vercel (inferencia en la nube).
// Aquí está inerte: solo se usan los tipos y el stream de mensajes del paquete `ai`, nunca un modelo.
// Esta prueba falla si algún archivo lo importa, directo o a través de `ai` (gateway, createGateway) o con un id de modelo «proveedor/modelo».
const IMPORTA_GATEWAY = /from\s+['"]@ai-sdk\/gateway['"]|require\(\s*['"]@ai-sdk\/gateway['"]\s*\)|import\(\s*['"]@ai-sdk\/gateway['"]\s*\)|\b(gateway|createGateway)\s*\(/;

test('sin nube: nadie importa @ai-sdk/gateway (viene con ai@7, inerte)', () => {
  // La regla detecta los casos que debe detectar.
  for (const malo of ["import { gateway } from '@ai-sdk/gateway';", "const g = require('@ai-sdk/gateway')", "await import('@ai-sdk/gateway')", "streamText({ model: gateway('openai/gpt-5') })", "const g = createGateway({})"]) {
    assert.ok(IMPORTA_GATEWAY.test(malo), `la regla no detecta: ${malo}`);
  }
  const archivos = ['server', 'web/src', 'scripts', 'apps'].flatMap((d) => fs.existsSync(path.join(ROOT, d)) ? archivosCodigo(path.join(ROOT, d)) : []);
  for (const f of archivos) {
    assert.ok(!IMPORTA_GATEWAY.test(fs.readFileSync(f, 'utf8')), `${path.relative(ROOT, f)} usa @ai-sdk/gateway (inferencia en la nube)`);
  }
});

test('mensajería: ZommIA, Sendblue y Twilio se usan solo como APIs HTTPS de SMS, sin inferencia ni redirecciones', async () => {
  const { enviarTwilio, configuracionTwilio } = await import('../server/notificaciones/proveedores/twilio.js');
  const { enviarZommia } = await import('../server/notificaciones/proveedores/zommia.js');
  const telefono = '+12025550101';
  const config = configuracionTwilio({ TWILIO_ACCOUNT_SID: `AC${'a'.repeat(32)}`, TWILIO_AUTH_TOKEN: 'token-de-prueba', TWILIO_FROM_SMS: '+12025550100' });
  let llamadas = 0;
  await enviarTwilio({ canal: 'sms', destino: telefono, mensaje: 'Mensaje de prueba' }, config, async (url, init) => {
    llamadas++;
    assert.equal(url.origin, 'https://api.twilio.com');
    assert.match(url.pathname, /^\/2010-04-01\/Accounts\/AC[0-9a-f]{32}\/Messages\.json$/);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.deepEqual([...init.body.keys()], ['From', 'To', 'Body']);
    assert.ok(init.signal instanceof AbortSignal);
    return Response.json({ sid: 'SM123', status: 'queued' }, { status: 201 });
  });
  await enviarZommia({ canal: 'sms', destino: telefono, mensaje: 'Mensaje de prueba' }, { base: 'https://sales.ikoodi.com/api/ext/v1', llave: 'zk_prueba' }, async (url, init) => {
    llamadas++;
    assert.equal(url.href, 'https://sales.ikoodi.com/api/ext/v1/message-campaigns');
    assert.equal(init.redirect, 'error');
    const cuerpo = JSON.parse(init.body);
    assert.equal(cuerpo.channel, 'sms');
    return Response.json({ campaignId: 'mcp_1', queued: 1, skipped: [] }, { status: 201 });
  });
  assert.equal(llamadas, 2);
});

test('Open-Meteo es una API de datos meteorológicos, sin inferencia de IA ni datos de viviendas', async (t) => {
  const { climaZonas } = await import('../server/clima/openmeteo.js');
  // Host de DATOS meteorológicos (pronóstico por coordenadas), no de inferencia: solo viajan centroides de zonas.
  const anterior = process.env.CLIMA_ARCHIVO;
  process.env.CLIMA_ARCHIVO = (await import('node:path')).join((await import('node:os')).tmpdir(), `clima-sin-nube-${process.pid}.json`);
  t.after(() => anterior === undefined ? delete process.env.CLIMA_ARCHIVO : process.env.CLIMA_ARCHIVO = anterior);
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  const datos = {
    plan: [], estaciones: [], lluvia: [],
    zonas: { features: [{ properties: { elemento: 'zona', id_zona: 'ZI-01' },
      geometry: { type: 'Polygon', coordinates: [[[-75, 10], [-74, 10], [-75, 11], [-75, 10]]] } }] },
  };
  await assert.rejects(climaZonas(datos), (e) => e.detalles?.codigo === 'CLIMA_SIN_DATOS');
  assert.equal(fetch.mock.callCount(), 1);
  const [url, opciones] = fetch.mock.calls[0].arguments;
  assert.equal(url.origin + url.pathname, 'https://api.open-meteo.com/v1/forecast');
  assert.equal(url.searchParams.get('latitude'), '10.333333');
  assert.equal(url.searchParams.get('longitude'), '-74.666667');
  assert.equal(opciones.body, undefined);
  assert.equal(opciones.redirect, 'error');
});

test('QVAC Fabric: solo el servidor del evento, por HTTPS; nunca una API de nube ni datos de hogares', async () => {
  const { destinoFabric, aptaFabric, generarFabric } = await import('../server/ia/fabric.js');
  for (const u of ['https://api.openai.com/v1', 'https://api.anthropic.com', 'https://generativelanguage.googleapis.com',
    'http://64.226.114.64:8080', 'https://64.226.114.64.ejemplo.com', 'https://u:p@64.226.114.64', 'https://localhost:8080', 'no-es-url'])
    assert.equal(destinoFabric(u).ok, false, `debería rechazar ${u}`);
  assert.equal(destinoFabric('https://64.226.114.64').ok, true);

  assert.equal(aptaFabric({ tipo: 'ficha-familia', sistema: '', usuario: '' }), false);
  assert.equal(aptaFabric({ tipo: 'explicar', sistema: '', usuario: '' }), false);
  assert.equal(aptaFabric({ tipo: 'preguntar', sistema: '', usuario: 'Datos de INM-00352: 4 personas' }), false);
  assert.equal(aptaFabric({ tipo: 'chat-zonas', sistema: 'zonas', usuario: 'resumen' }), true);
  // Lo que escribe la ciudadanía por SMS o WhatsApp: una dirección o un celular no salen a Fabric.
  assert.equal(aptaFabric({ tipo: 'preguntar', sistema: '', usuario: 'vivo en la Calle 52 # 28-26, ¿estoy en riesgo?' }), false);
  assert.equal(aptaFabric({ tipo: 'preguntar', sistema: '', usuario: 'cra 43 no 70-12' }), false);
  assert.equal(aptaFabric({ tipo: 'preguntar', sistema: '', usuario: 'llámenme al 300 123 4567' }), false);
  assert.equal(aptaFabric({ tipo: 'preguntar', sistema: '', usuario: 'mi número es +573001234567' }), false);
  assert.equal(aptaFabric({ tipo: 'preguntar', sistema: '', usuario: '¿qué hago si el arroyo crece? Plan de $34.705 M, 1.791 personas' }), true);

  // Con un destino no permitido no se hace ninguna petición.
  const antes = { p: process.env.QVAC_PROVEEDOR, u: process.env.QVAC_FABRIC_URL };
  const fetchOriginal = globalThis.fetch;
  let llamadas = 0;
  globalThis.fetch = async () => { llamadas++; throw new Error('no debería llamarse'); };
  try {
    process.env.QVAC_PROVEEDOR = 'fabric'; process.env.QVAC_FABRIC_URL = 'https://api.openai.com/v1';
    await assert.rejects(generarFabric({ history: [] }), { name: 'FabricError' });
    assert.equal(llamadas, 0);
  } finally {
    globalThis.fetch = fetchOriginal;
    for (const [k, v] of [['QVAC_PROVEEDOR', antes.p], ['QVAC_FABRIC_URL', antes.u]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
});

test('visión: sin los archivos locales no descarga modelos ni usa Fabric aunque estén habilitados', async (t) => {
  const { analizarFoto } = await import('../server/ia/vision.js');
  const variables = { IA: 'on', IA_VISION_MODELO: 'visionpsy_nano', IA_PERMITIR_DESCARGA: '1', QVAC_PROVEEDOR: 'fabric',
    QVAC_MODELOS_DIR: fs.mkdtempSync(path.join(process.env.TEMP || process.env.TMP || '/tmp', 'vision-sin-nube-')) };
  const originales = Object.fromEntries(Object.keys(variables).map((k) => [k, process.env[k]]));
  Object.assign(process.env, variables);
  t.after(() => {
    fs.rmdirSync(variables.QVAC_MODELOS_DIR);
    for (const [k, v] of Object.entries(originales)) v === undefined ? delete process.env[k] : process.env[k] = v;
  });
  const peticion = t.mock.method(globalThis, 'fetch', () => { throw new Error('La visión no debe usar HTTP'); });
  assert.deepEqual(await analizarFoto(Buffer.from('foto simulada'), { tipo: 'reporte' }), { estado: 'sin_modelo' });
  assert.equal(peticion.mock.callCount(), 0);
});

test('datos.gov.co es un portal de DATOS abiertos, sin inferencia de IA: solo agregados por DIVIPOLA', async (t) => {
  const { crearClienteSoda, HOST_SODA } = await import('../server/datos_abiertos/socrata.js');
  const { FUENTES } = await import('../server/datos_abiertos/index.js');
  assert.equal(HOST_SODA, 'www.datos.gov.co');
  const os = await import('node:os');
  const fs = await import('node:fs');
  const dir = fs.mkdtempSync((await import('node:path')).join(os.tmpdir(), 'da-sin-nube-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pedidos = [];
  const consultar = crearClienteSoda({ directorio: dir, fetch: async (url, opciones) => { pedidos.push({ url: new URL(url), opciones }); return Response.json([]); } });
  for (const f of FUENTES) await f.cargar(consultar, '08001').catch(() => {});
  assert.ok(pedidos.length >= FUENTES.length);
  for (const { url, opciones } of pedidos) {
    assert.equal(url.origin, 'https://www.datos.gov.co', `solo el portal de datos abiertos: ${url.origin}`);
    assert.ok(!HOSTS_NUBE.test(url.href));
    assert.equal(opciones.body, undefined, 'no se envía ningún dato del territorio, solo el filtro de la consulta');
  }
});
