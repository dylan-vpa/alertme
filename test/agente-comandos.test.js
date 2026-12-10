// Comandos «/» y herramientas nuevas del agente del chat: /pdf, /direccion, /barrio, /prevencion y /ayuda, más
// abrir la ficha de un inmueble y mover el mapa. Sin red ni modelos (IA=off): la dirección usa un buscador de prueba.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

process.env.IA = 'off';
const { cargarTodo } = await import('../server/datos/index.js');
const { crearIndices, detectarIntencion, COMANDOS } = await import('../server/api/chat.js');
const { ejecutar, validar, datosBarrio, documentoPlan, accionBarrio, resultadoDireccion } = await import('../server/ia/herramientas.js');
const { decidirPorReglas, textoHerramienta } = await import('../server/ia/agente-chat.js');
const { aptaFabric } = await import('../server/ia/fabric.js');
const tareas = await import('../server/ia/tareas.js');

let datos, idx, server, url;
before(async () => {
  datos = await cargarTodo();
  idx = crearIndices(datos);
  const { crearRutas } = await import('../server/api/rutas.js');
  const { rolDe } = await import('../server/api/privacidad.js');
  const manejar = crearRutas(datos);
  server = http.createServer(async (req, res) => {
    try { await manejar(req, res, new URL(req.url, 'http://x'), rolDe(req)); }
    catch (e) { if (!res.headersSent) { res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); } else res.end(); }
  });
  await new Promise((ok) => server.listen(0, ok));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => server?.close());

const chat = async (texto, rol) => {
  const r = await fetch(`${url}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Rol': rol },
    body: JSON.stringify({ messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: texto }] }] }) });
  assert.equal(r.status, 200, `${texto} (${rol})`);
  const partes = (await r.text()).split('\n').filter((l) => l.startsWith('data: {')).map((l) => JSON.parse(l.slice(6)));
  return {
    partes,
    texto: partes.filter((p) => p.type === 'text-delta').map((p) => p.delta).join(''),
    de: (tipo) => partes.filter((p) => p.type === `data-${tipo}`).map((p) => p.data),
  };
};
const herr = (t, rol = 'funcionario') => detectarIntencion(t, idx, rol);

test('comandos: /pdf, /direccion, /barrio, /prevencion y /ayuda están en la lista', () => {
  const nombres = COMANDOS.map((c) => c.cmd ?? c.comando ?? c.nombre ?? c);
  for (const c of ['pdf', 'direccion', 'barrio', 'prevencion', 'ayuda']) assert.ok(JSON.stringify(nombres).includes(c), c);
});

test('enrutador: los comandos y las frases llevan a la herramienta correcta', () => {
  assert.deepEqual(herr('/pdf').llamada, { herramienta: 'descargar_plan_pdf', argumentos: {} });
  assert.deepEqual(herr('/pdf ZI-01').llamada, { herramienta: 'descargar_plan_pdf', argumentos: { id_zona: 'ZI-01' } });
  assert.deepEqual(herr('/pdf san isidro').llamada.argumentos, { id_zona: 'ZI-01' }, 'la zona también por su nombre');
  assert.deepEqual(herr('descarga el PDF del plan de ZD-01').llamada.argumentos, { id_zona: 'ZD-01' });
  assert.deepEqual(herr('/direccion Calle 60 # 28-12').llamada, { herramienta: 'consultar_direccion', argumentos: { texto: 'Calle 60 # 28-12' } });
  assert.equal(herr('¿Cómo está la calle 60 # 28-12?').llamada.herramienta, 'consultar_direccion');
  assert.deepEqual(herr('/barrio Rebolo').llamada, { herramienta: 'consultar_barrio', argumentos: { nombre: 'Rebolo' } });
  assert.equal(herr('datos del barrio La Luz').llamada.herramienta, 'consultar_barrio');
  assert.equal(herr('abre la ficha de INM-00291').llamada.herramienta, 'abrir_inmueble');
  assert.equal(herr('/prevencion').intencion, 'plan_territorial');
  assert.equal(herr('plan de prevención').intencion, 'plan_territorial');
  assert.equal(herr('/ayuda').intencion, 'ayuda');
  // Lo que ya existía sigue igual.
  assert.deepEqual(herr('Plan para San Isidro'), { intencion: 'zona', id_zona: 'ZI-01' });
  assert.equal(herr('¿Por qué INM-00352 es crítico?').intencion, 'inmueble');
  assert.equal(herr('Muéstrame las zonas de inundación').intencion, 'filtrar');
});

test('reglas del agente: PDF, ficha, dirección, barrio y mapa sin modelo', () => {
  assert.equal(decidirPorReglas('quiero el pdf del plan de ZI-06')?.herramienta, 'descargar_plan_pdf');
  assert.equal(decidirPorReglas('abre la ficha de INM-00291')?.herramienta, 'abrir_inmueble');
  assert.equal(decidirPorReglas('riesgo en la carrera 46 # 72-10')?.herramienta, 'consultar_direccion');
  assert.equal(decidirPorReglas('cómo está el barrio Rebolo')?.herramienta, 'consultar_barrio');
  const m = decidirPorReglas('muéstrame en el mapa las zonas de deslizamiento');
  assert.equal(m?.herramienta, 'mostrar_en_mapa');
});

test('herramientas: el PDF es solo del equipo y la ficha solo de Prevención con el modelo local', async () => {
  assert.match(validar('descargar_plan_pdf', {}, 'publico').error, /no puede/);
  const r = await ejecutar({ herramienta: 'descargar_plan_pdf', argumentos: { id_zona: 'ZI-01' } }, { datos, rol: 'campo' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.resultado.accion, documentoPlan(datos, 'ZI-01'));
  assert.equal(r.resultado.accion.ruta, '/api/documentos/plan/ZI-01');
  assert.equal(r.resultado.tarjeta.tipo, 'documento');
  assert.equal(documentoPlan(datos, null).ruta, '/api/documentos/plan');
  assert.equal(documentoPlan(datos, 'ZZ-99'), null);

  assert.match(validar('abrir_inmueble', { id_inmueble: 'INM-00291' }, 'campo').error, /no puede/);
  assert.equal(validar('abrir_inmueble', { id_inmueble: 'INM-00291' }, 'funcionario', { motor: 'fabric' }).ok, false);
  const id = datos.inmuebles[0].id_inmueble;
  const f = await ejecutar({ herramienta: 'abrir_inmueble', argumentos: { id_inmueble: id } }, { datos, rol: 'funcionario' });
  assert.equal(f.resultado.accion.tipo, 'inmueble');
  assert.equal(f.resultado.accion.abrir, true);
});

test('barrio: geografía real del POT y cifras agregadas, nunca datos de una vivienda', async () => {
  const b = datosBarrio(datos, 'Rebolo');
  assert.equal(b.nombre, 'Rebolo');
  assert.equal(b.localidad, 'Suroriental');
  assert.ok(b.pot.area_ha > 0 && b.pot.arroyos.length > 0);
  assert.ok(b.zonas.some((z) => z.id_zona === 'ZI-01'));
  assert.doesNotMatch(JSON.stringify(b), /INM-\d|id_hogar|tel[eé]fono|c[eé]dula|jefe_hogar/i);
  assert.equal(accionBarrio(b).tipo, 'filtrar');
  assert.equal(datosBarrio(datos, 'Atlántida Perdida'), null);

  const r = await ejecutar({ herramienta: 'consultar_barrio', argumentos: { nombre: 'La Luz' } }, { datos, rol: 'publico' });
  assert.equal(r.resultado.tarjeta.tipo, 'barrio');
  assert.ok(r.resultado.tarjeta.datos.pot.plan_comunitario, 'La Luz tiene plan comunitario de gestión del riesgo');
  assert.match(textoHerramienta(r), /La Luz/);
});

test('dirección: punto en el mapa y tarjeta, con el buscador inyectado', async () => {
  const buscar = async () => ({
    estado: 'ubicada', direccion: 'Calle 1 # 2-3', mensaje: 'Ubicada.', punto: { lon: -74.8, lat: 10.98, etiqueta: 'Calle 1 # 2-3', precision: 'cuadra', metodo: 'indice' },
    evaluacion: { exposicion: 'cerca', nivel: 'medio', nivel_texto: 'riesgo medio', titulo: 'Cerca de una zona', explicacion: 'A 120 m de la zona.', zona: null, cauce_m: null, en_alerta: false, entorno: null, linea_emergencias: '123' },
  });
  const r = await ejecutar({ herramienta: 'consultar_direccion', argumentos: { texto: 'Calle 1 # 2-3' } }, { datos, rol: 'publico', buscar });
  assert.equal(r.ok, true);
  assert.deepEqual(r.resultado.accion, { tipo: 'punto', lon: -74.8, lat: 10.98, zoom: 17, etiqueta: 'Calle 1 # 2-3' });
  assert.equal(r.resultado.tarjeta.tipo, 'direccion');
  const no = resultadoDireccion({ estado: 'elegir', mensaje: '¿Cuál barrio?', candidatos: [{ nombre: 'Boston' }], lugares: [] });
  assert.equal(no.ubicada, false);
  assert.deepEqual(no.opciones, ['Boston']);
});

test('análisis de barrio con IA: tarea apta para Fabric (sin direcciones ni INM) y con respaldo', () => {
  const t = tareas.analisisBarrio(datos, datosBarrio(datos, 'Rebolo'));
  assert.equal(t.tipo, 'analisis-barrio');
  assert.equal(aptaFabric(t), true);
  assert.doesNotMatch(t.usuario, /INM-\d/);
  assert.match(t.plantilla(), /Rebolo/);
});

test('plan por zona: el contexto trae la proyección del plan de prevención', () => {
  const t = tareas.planZona(datos, datos.plan[0]);
  assert.match(t.usuario, /Proyección del plan de prevención/);
});

test('/api/chat: /pdf entrega el documento a Prevención y no a Ciudadanía', async () => {
  const f = await chat('/pdf ZI-01', 'funcionario');
  assert.ok(f.de('accion').some((a) => a.tipo === 'documento' && a.ruta === '/api/documentos/plan/ZI-01'));
  assert.ok(f.de('tarjeta').some((t) => t.tipo === 'documento'));
  const p = await chat('/pdf ZI-01', 'publico');
  assert.ok(!p.de('accion').some((a) => a.tipo === 'documento'));
  assert.ok(!p.de('tarjeta').some((t) => t.tipo === 'documento'));
});

test('/api/chat: /barrio, /prevencion y /ayuda', async () => {
  const b = await chat('/barrio Rebolo', 'funcionario');
  assert.ok(b.de('tarjeta').some((t) => t.tipo === 'barrio' && t.datos.nombre === 'Rebolo'));
  assert.ok(b.de('accion').length > 0, 'el mapa se mueve al barrio');
  assert.match(b.texto, /Rebolo/);

  const pv = await chat('/prevencion', 'funcionario');
  assert.ok(pv.de('accion').some((a) => a.tipo === 'abrir_panel' && a.panel === 'plan-territorial'));
  assert.ok(pv.de('tarjeta').some((t) => t.tipo === 'documento' && t.datos.ruta === '/api/documentos/plan'));
  const pvPub = await chat('/prevencion', 'publico');
  assert.ok(!pvPub.de('tarjeta').some((t) => t.tipo === 'documento'));

  const a = await chat('/ayuda', 'campo');
  assert.match(a.texto, /\/pdf/);
  assert.match(a.texto, /\/direccion/);
});

test('/api/chat: /presupuesto para Prevención y /plan de visitas para Campo', async () => {
  const p = await chat('/presupuesto 5.000 millones', 'funcionario');
  assert.ok(p.de('tarjeta').some((t) => t.tipo === 'presupuesto' && t.datos.monto_cop === 5e9));
  assert.match(p.texto, /se financia el \d+ % del plan/);
  const c = await chat('/plan', 'campo');
  assert.ok(c.de('tarjeta').some((t) => t.tipo === 'plan_visitas' && t.datos.jornadas.length > 0));
  assert.match(c.texto, /Día 1/);
  const pub = await chat('/presupuesto 5.000 millones', 'publico');
  assert.ok(!pub.de('tarjeta').some((t) => t.tipo === 'presupuesto'));
});

test('/api/chat: presupuesto y proyección abren el panel Escenarios con el mismo monto', async () => {
  const p = await chat('¿qué alcanzo a hacer con 8 mil millones priorizando vulnerables?', 'funcionario');
  const panel = p.de('accion').find((a) => a.tipo === 'abrir_panel');
  assert.deepEqual(panel, { tipo: 'abrir_panel', panel: 'escenarios', params: { monto: '8000000000', criterio: 'vulnerables' } });
  const c = await chat('qué cambia en ZD-01 si se aplica el plan', 'campo');
  assert.equal(c.de('accion').find((a) => a.tipo === 'abrir_panel')?.params.zona, 'ZD-01');
  const m = await chat('¿cuánta plata necesito para bajar los críticos a la mitad?', 'funcionario');
  assert.match(m.texto, /Para lograr el \*\*50 % de la meta\*\*/);
});

test('/api/chat: «¿qué zonas atiendo primero?» nombra las zonas del plan sin esperar a la IA', async () => {
  const r = await chat('¿qué zonas atiendo primero?', 'funcionario');
  assert.match(r.texto, /1\. \*\*.+\(ZI-01\)\*\*/);
  assert.equal(r.de('accion')[0].zonas.length, 5);
});

test('/api/chat: «¿es rentable?» argumenta con el presupuesto de la Alcaldía y la réplica en otros municipios', async () => {
  for (const t of ['¿este modelo es rentable?', '¿sirve para otros municipios?', '¿cuánto cuesta implementar AlertMe?']) {
    assert.equal(herr(t).intencion, 'rentabilidad', t);
  }
  const r = await chat('¿este modelo es rentable para la alcaldía?', 'funcionario');
  assert.match(r.texto, /Alcaldía de Barranquilla/);
  assert.match(r.texto, /la mitad de esa meta/);
  assert.match(r.texto, /otros distritos y municipios/);
  assert.equal(herr('¿es rentable?', 'publico').intencion, 'preguntar');
});

test('/api/finanzas: solo Prevención', async () => {
  const { puede } = await import('../server/api/permisos.js');
  assert.equal(puede('funcionario', 'finanzas'), true);
  assert.equal(puede('campo', 'finanzas'), false);
  assert.equal(puede('publico', 'finanzas'), false);
});
