// Herramientas dentro del chat (server/ia/agente-chat.js) con motores inyectados: nunca se llama a Fabric ni al
// modelo local reales aquí (la prueba real está en docs/arquitectura.md, «Herramientas en el chat»).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cargarTodo } from '../server/datos/index.js';
import { decidir, decidirPorReglas, pideHerramienta, textoHerramienta, usarHerramienta } from '../server/ia/agente-chat.js';
import { _permitirDestinoPrueba, elegirProveedor } from '../server/ia/fabric.js';

const datos = await cargarTodo();
const zona = datos.plan[0].id_zona;
const inm = datos.inmuebles[0].id_inmueble;
const conFabric = () => ({ listo: true });
const sinFabric = () => ({ listo: false });

test('solo se decide herramienta cuando la pregunta suena a acción o a un código', () => {
  assert.ok(pideHerramienta(`Abre el plan de ${zona}`));
  assert.ok(pideHerramienta('prepara un aviso por SMS para ZI-01'));
  assert.ok(!pideHerramienta('¿Qué dice la Ley 1523 sobre los comités?'));
});

test('Fabric: tools nativas con tool_choice auto; la llamada se valida con el rol', async () => {
  let pedido;
  const fabric = async (p) => { pedido = p; return { tool_calls: [{ id: 'c1', function: { name: 'abrir_panel', arguments: JSON.stringify({ panel: 'plan', id_zona: zona }) } }], modelo: 'qwen' }; };
  const d = await decidir(`Abre el plan de ${zona}`, 'publico', { fabric, estado: conFabric });
  assert.equal(d.motor, 'fabric');
  assert.deepEqual(d.llamada, { herramienta: 'abrir_panel', argumentos: { panel: 'plan', id_zona: zona } });
  assert.equal(pedido.herramientas.tool_choice, 'auto');
  assert.deepEqual(pedido.herramientas.tools.map((t) => t.function.name), ['abrir_panel', 'mostrar_en_mapa', 'consultar_direccion', 'consultar_barrio'],
    'ciudadanía solo abre paneles, mueve el mapa y consulta datos públicos (dirección y barrio)');
  // Una herramienta fuera del rol no se ejecuta.
  const mala = async () => ({ tool_calls: [{ function: { name: 'preparar_aviso', arguments: JSON.stringify({ id_zona: zona, canal: 'sms' }) } }] });
  const r = await decidir(`prepara un aviso para ${zona}`, 'publico', { fabric: mala, estado: conFabric });
  assert.equal(r.llamada, null);
  assert.match(r.error, /no puede usar/);
});

test('una pregunta con un código de inmueble nunca sale a Fabric: decide el modelo local', async () => {
  let fabricLlamado = false;
  const fabric = async () => { fabricLlamado = true; return { tool_calls: [] }; };
  const generarLocal = async () => `{"herramienta":"explicar_vivienda","argumentos":{"id_inmueble":"${inm}"}}`;
  const d = await decidir(`¿Por qué ${inm} es crítico?`, 'funcionario', { fabric, estado: conFabric, generarLocal });
  assert.equal(fabricLlamado, false);
  assert.equal(d.motor, 'local');
  assert.equal(d.llamada.herramienta, 'explicar_vivienda');
});

test('modelo local: JSON inválido se reintenta una vez y luego sigue sin herramienta', async () => {
  const respuestas = ['no sé', '<think>…</think>{"herramienta":"abrir_panel","argumentos":{"panel":"lluvia"}}'];
  const d = await decidir('muéstrame la alerta por lluvia en un panel', 'campo', { estado: sinFabric, generarLocal: async () => respuestas.shift() });
  assert.deepEqual(d.llamada, { herramienta: 'abrir_panel', argumentos: { panel: 'lluvia' } });
  const nunca = await decidir('abre algo', 'campo', { estado: sinFabric, generarLocal: async () => 'nada' });
  assert.equal(nunca.llamada, null);
  assert.ok(nunca.error);
});

test('si Fabric falla, decide el modelo local; sin modelo local, queda sin herramienta', async () => {
  const caido = async () => { throw new Error('ECONNREFUSED'); };
  const generarLocal = async () => '{"herramienta":"abrir_panel","argumentos":{"panel":"lluvia"}}';
  const d = await decidir('abre el panel de alerta por lluvia', 'funcionario', { fabric: caido, estado: conFabric, generarLocal });
  assert.equal(d.motor, 'local');
  assert.deepEqual(d.llamada, { herramienta: 'abrir_panel', argumentos: { panel: 'lluvia' } });
  const sinLocal = await decidir('abre el panel de alerta por lluvia', 'funcionario', { fabric: caido, estado: conFabric, local: () => false });
  assert.deepEqual([sinLocal.motor, sinLocal.llamada], [null, null]);
  assert.match(sinLocal.error, /ECONNREFUSED/);
});

test('sin modelo local ni Fabric no hay decisión (el chat sigue con la búsqueda normal)', async () => {
  const d = await decidir(`Abre el plan de ${zona}`, 'funcionario', { estado: sinFabric, local: () => false });
  assert.deepEqual([d.motor, d.llamada], [null, null]);
});

test('acción explícita sin modelo: reglas fijas que no adivinan (panel nombrado, zona y canal escritos)', async () => {
  assert.deepEqual(decidirPorReglas(`Llévame al plan de ${zona}`), { herramienta: 'abrir_panel', argumentos: { panel: 'plan', id_zona: zona } });
  assert.deepEqual(decidirPorReglas('Abre la lista priorizada'), { herramienta: 'abrir_panel', argumentos: { panel: 'prioridad' } });
  assert.deepEqual(decidirPorReglas(`Prepara un aviso por WhatsApp para ${zona}`), { herramienta: 'preparar_aviso', argumentos: { id_zona: zona, canal: 'whatsapp' } });
  assert.equal(decidirPorReglas('Prepara un aviso para la zona'), null, 'sin zona ni canal no se inventa nada');
  const r = await usarHerramienta('Abre el panel de calidad de datos', { datos, rol: 'publico' }, { reglas: true, estado: sinFabric, local: () => false });
  assert.equal(r.decision.motor, 'reglas');
  assert.deepEqual(r.ejecucion.resultado.accion, { tipo: 'abrir_panel', panel: 'calidad' });
  // Ciudadanía no puede preparar avisos aunque lo pida.
  const p = await usarHerramienta(`Prepara un aviso por SMS para ${zona}`, { datos, rol: 'publico' }, { reglas: true, estado: sinFabric, local: () => false });
  assert.equal(p.ejecucion.ok, false);
});

test('el chat manda las acciones explícitas a las herramientas antes que a las intenciones', async () => {
  const { detectarIntencion, crearIndices } = await import('../server/api/chat.js');
  const idx = crearIndices(datos);
  assert.equal(detectarIntencion(`Abre el plan de ${zona}`, idx).intencion, 'agente');
  assert.equal(detectarIntencion(`Prepárame un borrador de aviso por SMS para ${zona}`, idx).intencion, 'agente');
  assert.equal(detectarIntencion(`Plan para ${zona}`, idx).intencion, 'zona', 'una pregunta sigue con su respuesta de siempre');
});

test('ejecución: abrir_panel devuelve una acción para la interfaz y preparar_aviso solo un borrador', async () => {
  const generar = (json) => async () => json;
  const a = await usarHerramienta(`Abre el plan de ${zona}`, { datos, rol: 'funcionario' },
    { estado: sinFabric, generarLocal: generar(`{"herramienta":"abrir_panel","argumentos":{"panel":"plan","id_zona":"${zona}"}}`) });
  assert.deepEqual(a.ejecucion.resultado.accion, { tipo: 'abrir_panel', panel: 'plan', id_zona: zona });
  assert.match(textoHerramienta(a.ejecucion), /abrí el panel «Plan por zona» en la zona/);
  const b = await usarHerramienta(`prepara un aviso por sms para ${zona}`, { datos, rol: 'funcionario' },
    { estado: sinFabric, generarLocal: generar(`{"herramienta":"preparar_aviso","argumentos":{"id_zona":"${zona}","canal":"sms"}}`) });
  assert.equal(b.ejecucion.resultado.borrador.enviado, false);
  assert.equal(b.ejecucion.resultado.borrador.requiere_aprobacion, true);
  assert.match(textoHerramienta(b.ejecucion), /no se envió/);
  const c = await usarHerramienta(`¿va a llover en ${zona}? clima`, { datos, rol: 'campo', clima: { zona: async () => ({ disponible: false, motivo: 'Sin conexión al servicio de clima.' }) } },
    { estado: sinFabric, generarLocal: generar(`{"herramienta":"consultar_clima_zona","argumentos":{"id_zona":"${zona}"}}`) });
  assert.match(textoHerramienta(c.ejecucion), /Clima no disponible: Sin conexión/);
});

test('decidirFabric real: cuerpo OpenAI con tools y sin streaming (servidor simulado)', async (t) => {
  const { decidirFabric } = await import('../server/ia/fabric.js');
  const http = await import('node:http');
  let cuerpo;
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; }).on('end', () => {
      cuerpo = JSON.parse(b);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ model: 'qwen3-fabric', choices: [{ message: { content: null, tool_calls: [{ id: 'x', type: 'function', function: { name: 'abrir_panel', arguments: '{"panel":"indicadores"}' } }] } }] }));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${srv.address().port}`;
  const antes = { ...process.env };
  t.after(() => { srv.close(); _permitirDestinoPrueba(null); elegirProveedor(null); for (const k of ['QVAC_FABRIC_URL', 'QVAC_FABRIC_TOKEN', 'QVAC_PROVEEDOR']) antes[k] === undefined ? delete process.env[k] : process.env[k] = antes[k]; });
  process.env.QVAC_FABRIC_URL = url; process.env.QVAC_FABRIC_TOKEN = 'token-de-prueba'; process.env.QVAC_PROVEEDOR = 'fabric';
  _permitirDestinoPrueba(url);
  const r = await decidirFabric({ history: [{ role: 'user', content: 'abre indicadores' }], herramientas: { tools: [{ type: 'function', function: { name: 'abrir_panel' } }], tool_choice: 'auto' } });
  assert.equal(cuerpo.stream, false);
  assert.equal(cuerpo.tool_choice, 'auto');
  assert.equal(r.tool_calls[0].function.name, 'abrir_panel');
});
