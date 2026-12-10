// Herramientas del agente (server/ia/herramientas.js): mismo registro para Fabric (tools nativas) y el modelo local
// (JSON validado). Sin red ni modelos: los generadores son de prueba y los datos son los del territorio.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { cargarTodo } from '../server/datos/index.js';
import {
  HERRAMIENTAS, disponibles, validar, ejecutar, paraFabric, acumularToolCalls, interpretarFabric,
  promptLocal, extraerJson, interpretarLocal, decidirLocal,
} from '../server/ia/herramientas.js';

let datos;
before(async () => { datos = await cargarTodo(); });
const ctx = (rol, extra = {}) => ({ datos, rol, ...extra });

test('registro: las trece herramientas, con esquema y roles', () => {
  assert.deepEqual(HERRAMIENTAS.map((h) => h.nombre).sort(),
    ['abrir_inmueble', 'abrir_panel', 'consultar_barrio', 'consultar_clima_zona', 'consultar_direccion', 'consultar_plan_zona',
      'descargar_plan_pdf', 'explicar_vivienda', 'mostrar_en_mapa', 'plan_visitas', 'preparar_aviso', 'proyectar_plan', 'simular_presupuesto']);
  for (const h of HERRAMIENTAS) {
    assert.equal(h.parametros.type, 'object');
    assert.equal(h.parametros.additionalProperties, false);
    for (const r of h.parametros.required) assert.ok(h.parametros.properties[r], `${h.nombre}: falta ${r} en properties`);
  }
  assert.deepEqual(disponibles('publico').map((h) => h.nombre), ['abrir_panel', 'mostrar_en_mapa', 'consultar_direccion', 'consultar_barrio']);
  // Abrir la ficha de un inmueble es solo de Prevención y solo con el modelo local (lleva un INM-).
  assert.ok(!disponibles('campo').some((h) => h.nombre === 'abrir_inmueble'));
  assert.ok(!disponibles('funcionario', { motor: 'fabric' }).some((h) => h.nombre === 'abrir_inmueble'));
});

test('Fabric: tools en formato OpenAI, sin la herramienta de vivienda ni datos de inmuebles', () => {
  const { tools, tool_choice } = paraFabric('funcionario');
  assert.equal(tool_choice, 'auto');
  assert.ok(tools.every((t) => t.type === 'function' && t.function.name && t.function.parameters));
  assert.ok(!tools.some((t) => t.function.name === 'explicar_vivienda'), 'explicar_vivienda es soloLocal');
  assert.doesNotMatch(JSON.stringify(tools), /INM-\d|id_hogar|tel[eé]fono|c[eé]dula/i);
  assert.equal(validar('explicar_vivienda', { id_inmueble: 'INM-00291' }, 'funcionario', { motor: 'fabric' }).ok, false);
});

test('validar: rol, formato, enum, tamaño y argumentos de más', () => {
  assert.equal(validar('consultar_plan_zona', { id_zona: 'ZI-06' }, 'funcionario').ok, true);
  assert.match(validar('consultar_plan_zona', { id_zona: 'ZI-06' }, 'publico').error, /no puede/);
  assert.match(validar('consultar_plan_zona', { id_zona: 'zona 6' }, 'funcionario').error, /formato/);
  assert.match(validar('consultar_plan_zona', {}, 'funcionario').error, /Falta id_zona/);
  assert.match(validar('consultar_plan_zona', { id_zona: 'ZI-06', sql: 'x' }, 'funcionario').error, /no permitido/);
  assert.match(validar('preparar_aviso', { id_zona: 'ZI-06', canal: 'correo' }, 'funcionario').error, /whatsapp, sms, voz/);
  assert.match(validar('preparar_aviso', { id_zona: 'ZI-06', canal: 'sms', mensaje: 'x'.repeat(321) }, 'funcionario').error, /320/);
  assert.match(validar('borrar_todo', {}, 'funcionario').error, /No existe/);
});

test('consultar_plan_zona y explicar_vivienda devuelven datos del modelo, sin hogares', async () => {
  const p = await ejecutar({ herramienta: 'consultar_plan_zona', argumentos: { id_zona: 'ZI-06' } }, ctx('funcionario'));
  const z = datos.plan.find((x) => x.id_zona === 'ZI-06');
  assert.equal(p.ok, true);
  assert.equal(p.resultado.orden, z.orden);
  assert.equal(p.resultado.criticos_post, z.criticos_post);
  const otra = await ejecutar({ herramienta: 'consultar_plan_zona', argumentos: { id_zona: 'ZI-99' } }, ctx('funcionario'));
  assert.equal(otra.resultado.encontrado, false);

  const x = datos.inmuebles[0];
  const v = await ejecutar({ herramienta: 'explicar_vivienda', argumentos: { id_inmueble: x.id_inmueble } }, ctx('funcionario'));
  assert.equal(v.soloLocal, true);
  assert.equal(v.resultado.puntaje, x.puntaje);
  assert.equal(v.resultado.puntaje_post, x.puntaje_post);
  assert.doesNotMatch(JSON.stringify(v.resultado), /id_hogar|HOG-|telefono|sisben|lat|lon/i);
});

test('abrir_panel respeta los paneles de cada rol y devuelve la acción para la interfaz', async () => {
  const a = await ejecutar({ herramienta: 'abrir_panel', argumentos: { panel: 'mapa', id_zona: 'ZI-06' } }, ctx('publico'));
  assert.deepEqual(a.resultado, { abierto: true, accion: { tipo: 'abrir_panel', panel: 'mapa', id_zona: 'ZI-06' } });
  const b = await ejecutar({ herramienta: 'abrir_panel', argumentos: { panel: 'prioridad' } }, ctx('campo'));
  assert.equal(b.resultado.abierto, false);
  assert.match(validar('abrir_panel', { panel: 'usuarios' }, 'funcionario').error, /uno de/);
});

test('consultar_clima_zona: sin servicio de clima dice «no disponible»; con él, lo consulta', async () => {
  const sin = await ejecutar({ herramienta: 'consultar_clima_zona', argumentos: { id_zona: 'ZI-06' } }, ctx('campo'));
  assert.deepEqual(sin.resultado, { disponible: false, motivo: 'El servicio de clima todavía no está conectado.' });
  const pedidas = [];
  const clima = { zona: async (id) => { pedidas.push(id); return { lluvia_mm_h: 12, fuente: 'prueba' }; } };
  const con = await ejecutar({ herramienta: 'consultar_clima_zona', argumentos: { id_zona: 'ZI-06' } }, ctx('campo', { clima }));
  assert.deepEqual(pedidas, ['ZI-06']);
  assert.equal(con.resultado.disponible, true);
  assert.equal(con.resultado.lluvia_mm_h, 12);
});

test('preparar_aviso solo crea un borrador pendiente de aprobación; nunca envía', async () => {
  const r = await ejecutar({ herramienta: 'preparar_aviso', argumentos: { id_zona: 'ZI-06', canal: 'whatsapp' } }, ctx('funcionario', { ahora: () => 0 }));
  assert.equal(r.efecto, 'borrador');
  assert.equal(r.resultado.creado, true);
  const b = r.resultado.borrador;
  assert.equal(b.estado, 'borrador');
  assert.equal(b.requiere_aprobacion, true);
  assert.equal(b.enviado, false);
  assert.equal(b.creado_en, '1970-01-01T00:00:00.000Z');
  assert.ok(b.mensaje.length <= 320);
  const campo = await ejecutar({ herramienta: 'preparar_aviso', argumentos: { id_zona: 'ZI-06', canal: 'sms' } }, ctx('campo'));
  assert.equal(campo.ok, false);
});

test('Fabric: tool_calls partidas por SSE se juntan y se validan', () => {
  const acum = [];
  acumularToolCalls(acum, [{ index: 0, id: 'call_1', function: { name: 'consultar_plan', arguments: '{"id_z' } }]);
  acumularToolCalls(acum, [{ index: 0, function: { name: '_zona', arguments: 'ona":"ZI-06"}' } }]);
  acumularToolCalls(acum, [{ index: 1, id: 'call_2', function: { name: 'explicar_vivienda', arguments: '{"id_inmueble":"INM-00291"}' } }]);
  const [a, b] = interpretarFabric(acum, 'funcionario');
  assert.deepEqual(a, { id: 'call_1', ok: true, llamada: { herramienta: 'consultar_plan_zona', argumentos: { id_zona: 'ZI-06' } } });
  assert.equal(b.ok, false, 'Fabric no puede pedir la herramienta de vivienda');
  assert.equal(interpretarFabric([{ function: { name: 'abrir_panel', arguments: '{roto' } }], 'funcionario')[0].ok, false);
});

test('modelo local: el prompt lista solo lo del rol y el JSON se extrae aunque venga con ruido', () => {
  assert.match(promptLocal('funcionario'), /explicar_vivienda/);
  assert.doesNotMatch(promptLocal('publico'), /preparar_aviso|explicar_vivienda/);
  assert.deepEqual(extraerJson('<think>uso {x}</think>\n```json\n{"herramienta":"abrir_panel","argumentos":{"panel":"mapa"}}\n```'),
    { herramienta: 'abrir_panel', argumentos: { panel: 'mapa' } });
  assert.deepEqual(extraerJson('Claro: {"herramienta":"x","argumentos":{"mensaje":"llave } dentro"}} listo'),
    { herramienta: 'x', argumentos: { mensaje: 'llave } dentro' } });
  assert.deepEqual(interpretarLocal('{"herramienta": null}', 'funcionario'), { ok: true, llamada: null });
  assert.equal(interpretarLocal('no sé', 'funcionario').ok, false);
});

test('decidirLocal reintenta una vez con el error y luego se rinde sin herramienta', async () => {
  const respuestas = ['{"herramienta":"consultar_plan_zona","argumentos":{"id_zona":"seis"}}', '{"herramienta":"consultar_plan_zona","argumentos":{"id_zona":"ZI-06"}}'];
  const vistos = [];
  const gen = async ({ usuario }) => { vistos.push(usuario); return respuestas.shift(); };
  const r = await decidirLocal('¿Cuál es el plan de la ZI-06?', 'funcionario', gen);
  assert.deepEqual(r, { ok: true, llamada: { herramienta: 'consultar_plan_zona', argumentos: { id_zona: 'ZI-06' } } });
  assert.match(vistos[1], /no tiene el formato esperado/);
  const nada = await decidirLocal('hola', 'funcionario', async () => 'texto libre');
  assert.equal(nada.ok, false);
  assert.equal(nada.llamada, null);
});
