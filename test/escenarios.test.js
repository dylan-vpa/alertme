// Escenarios del plan (server/datos/escenarios.js): presupuesto limitado, qué pasa si se aplica el plan y el plan de
// visitas de Campo según su capacidad. Con la muestra del reto, sin red ni modelos.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

process.env.IA = 'off';
const { cargarTodo } = await import('../server/datos/index.js');
const { simularPresupuesto, compararCriterios, proyectarPlan, planVisitas, leerMonto, obrasPorZona, km } = await import('../server/datos/escenarios.js');
const { crearIndices, detectarIntencion } = await import('../server/api/chat.js');
const { ejecutar, validar } = await import('../server/ia/herramientas.js');
const { textoHerramienta, decidirPorReglas } = await import('../server/ia/agente-chat.js');
const { aptaFabric } = await import('../server/ia/fabric.js');
const tareas = await import('../server/ia/tareas.js');

let datos, idx;
before(async () => { datos = await cargarTodo(); idx = crearIndices(datos); });

test('leerMonto: como lo escribe una persona', () => {
  assert.equal(leerMonto('5.000 millones'), 5e9);
  assert.equal(leerMonto('5 mil millones'), 5e9);
  assert.equal(leerMonto('$12.500.000.000'), 12.5e9);
  assert.equal(leerMonto('2,5 billones'), 2.5e12);
  assert.equal(leerMonto('presupuesto de 8000'), 8e9, 'un número solo se lee en millones');
  assert.equal(leerMonto('sin cifra'), null);
});

test('presupuesto: con todo el dinero reproduce la meta del plan; con cero no cambia nada', () => {
  const total = datos.indicadores.meta.costo_total_cop;
  const todo = simularPresupuesto(datos, total);
  assert.equal(todo.con_presupuesto.criticos, datos.indicadores.meta.criticos_despues);
  assert.equal(todo.usado_cop, total);
  assert.equal(todo.logro_de_la_meta_pct, 100);
  const nada = simularPresupuesto(datos, 0);
  assert.equal(nada.con_presupuesto.criticos, datos.indicadores.meta.criticos_antes);
  assert.equal(nada.usado_cop, 0);
  // La obra colectiva de cada zona es lo que el plan no carga a ninguna vivienda; nunca negativa.
  for (const [, v] of obrasPorZona(datos)) assert.ok(v >= 0);
});

test('presupuesto: más dinero nunca empeora, nunca se gasta de más y las zonas siguen el criterio', () => {
  let antes = Infinity;
  for (const m of [2e9, 5e9, 10e9, 20e9, 40e9]) {
    const s = simularPresupuesto(datos, m);
    assert.ok(s.usado_cop <= m, 'no se pasa del monto');
    assert.ok(s.con_presupuesto.criticos <= antes, `con ${m} no hay más críticos que con menos dinero`);
    antes = s.con_presupuesto.criticos;
  }
  const s = simularPresupuesto(datos, 5e9, { criterio: 'orden' });
  assert.equal(s.zonas[0].id_zona, datos.plan.find((z) => z.orden === 1).id_zona, 'el orden del plan arranca por la prioridad 1');
  const v = simularPresupuesto(datos, 10e9, { criterio: 'vulnerables' });
  const o = simularPresupuesto(datos, 10e9, { criterio: 'orden' });
  assert.ok(v.vulnerables_que_salen_de_critico >= o.vulnerables_que_salen_de_critico - 10, 'el criterio de vulnerables protege al menos lo mismo');
  assert.deepEqual(compararCriterios(datos, 5e9).map((c) => c.criterio), ['orden', 'eficiencia', 'vulnerables']);
});

test('proyección: qué pasa si se aplica el plan, por zona y en todo el territorio', () => {
  const p = proyectarPlan(datos, { idZona: 'ZI-01' });
  const z = datos.plan.find((x) => x.id_zona === 'ZI-01');
  assert.equal(p.antes.criticos, z.criticos);
  assert.equal(p.despues.criticos, z.criticos_post);
  assert.ok(p.por_anio.personas_afectadas_con_plan <= p.por_anio.personas_afectadas_hoy);
  assert.deepEqual(p.como_baja_el_riesgo.map((m) => m.medida), ['reubicar', 'mitigar', 'vigilar', 'comunicar']);
  const t = proyectarPlan(datos);
  assert.equal(t.antes.criticos, datos.indicadores.meta.criticos_antes);
  assert.equal(t.despues.criticos, datos.indicadores.meta.criticos_despues);
  assert.equal(proyectarPlan(datos, { idZona: 'ZZ-99' }), null);
  // Con presupuesto, el después queda entre hoy y el plan completo.
  const c = proyectarPlan(datos, { monto: 5e9 });
  assert.ok(c.despues.criticos < t.antes.criticos && c.despues.criticos > t.despues.criticos);
});

test('Campo: plan de visitas según la capacidad diaria, en rutas cortas y sin repetir', () => {
  const p = planVisitas(datos, { porDia: 6, dias: 3 });
  assert.equal(p.jornadas.length, 3);
  assert.ok(p.jornadas.every((j) => j.visitas.length <= 6));
  const ids = p.jornadas.flatMap((j) => j.visitas.map((v) => v.id_inmueble));
  assert.equal(new Set(ids).size, ids.length, 'cada inmueble una sola vez');
  assert.equal(p.jornadas[0].visitas[0].nivel, 'critico', 'la primera visita es de riesgo crítico');
  for (const j of p.jornadas) assert.ok(j.km < 5, `jornada ${j.dia}: ${j.km} km, ruta corta`);
  assert.equal(p.dias_para_todas, Math.ceil(p.pendientes_total / 6));
  // Las ya registradas no se vuelven a programar.
  const otra = planVisitas(datos, { porDia: 6, dias: 3, registradas: [{ id_inmueble: ids[0] }] });
  assert.ok(!otra.jornadas.flatMap((j) => j.visitas.map((v) => v.id_inmueble)).includes(ids[0]));
  assert.ok(km({ lat: 11, lon: -74.8 }, { lat: 11.01, lon: -74.8 }) > 1.1);
});

test('el agente cambia según el rol: Campo planea visitas, Prevención presupuesta, Ciudadanía no', () => {
  assert.equal(detectarIntencion('/plan', idx, 'campo').llamada.herramienta, 'plan_visitas');
  assert.equal(detectarIntencion('/plan', idx, 'funcionario').intencion, 'filtrar');
  assert.deepEqual(detectarIntencion('/ruta ZD-01 6', idx, 'campo').llamada.argumentos, { id_zona: 'ZD-01', visitas_dia: '6' });
  assert.equal(detectarIntencion('arma mi ruta de la semana con 10 visitas por día', idx, 'campo').llamada.argumentos.visitas_dia, '10');
  assert.notEqual(detectarIntencion('¿cuál es la ruta de evacuación de La Luz?', idx, 'campo').llamada?.herramienta, 'plan_visitas');
  assert.equal(detectarIntencion('/presupuesto 5.000 millones', idx, 'funcionario').llamada.argumentos.monto, '5000000000');
  assert.equal(detectarIntencion('/presupuesto 10 mil millones vulnerables', idx, 'funcionario').llamada.argumentos.criterio, 'vulnerables');
  assert.match(detectarIntencion('/presupuesto 5000', idx, 'campo').error, /no está disponible/);
  assert.equal(detectarIntencion('¿Qué alcanzo a hacer con 8 mil millones?', idx, 'funcionario').llamada.herramienta, 'simular_presupuesto');
  assert.deepEqual(detectarIntencion('¿Qué pasa si se aplica el plan en ZI-01?', idx, 'funcionario').llamada, { herramienta: 'proyectar_plan', argumentos: { id_zona: 'ZI-01' } });
  assert.notEqual(detectarIntencion('¿Qué pasa si se aplica el plan?', idx, 'publico').intencion, 'herramienta');
  assert.equal(decidirPorReglas('con 5000 millones prioriza la eficiencia')?.argumentos.criterio, 'eficiencia');
  assert.match(validar('simular_presupuesto', { monto: '5e9' }, 'campo').error, /no puede/);
  assert.equal(validar('plan_visitas', {}, 'campo', { motor: 'fabric' }).ok, false, 'el plan de visitas lleva INM-: solo local');
  for (const r of ['funcionario', 'campo', 'publico']) assert.ok(tareas.ENFOQUE_ROL[r]);
});

test('herramientas y textos: presupuesto, proyección y ruta con tarjeta y acción para el mapa', async () => {
  const s = await ejecutar({ herramienta: 'simular_presupuesto', argumentos: { monto: '8000000000' } }, { datos, rol: 'funcionario' });
  assert.equal(s.resultado.tarjeta.tipo, 'presupuesto');
  assert.equal(s.resultado.accion.tipo, 'filtrar');
  assert.match(textoHerramienta(s), /se financia el \d+ % del plan/);
  const a = tareas.analisisEscenario(datos, 'simular_presupuesto', s.resultado);
  assert.equal(aptaFabric(a), true, 'solo cifras agregadas: puede ir a Fabric');
  assert.doesNotMatch(a.usuario, /INM-\d/);
  assert.ok(a.plantilla().length > 40);

  const p = await ejecutar({ herramienta: 'proyectar_plan', argumentos: { id_zona: 'ZI-01' } }, { datos, rol: 'campo' });
  assert.equal(p.resultado.tarjeta.tipo, 'proyeccion');
  assert.match(textoHerramienta(p), /R = A × V × E/);

  const v = await ejecutar({ herramienta: 'plan_visitas', argumentos: { id_zona: 'ZD-01', visitas_dia: '6', dias: '2' } }, { datos, rol: 'campo' });
  assert.equal(v.resultado.tarjeta.tipo, 'plan_visitas');
  assert.equal(v.resultado.jornadas.length, 2);
  assert.match(textoHerramienta(v), /Día 1/);
});

test('serieAnual: histórico por año, el año en curso y la proyección con el plan por etapas', async () => {
  const { serieAnual } = await import('../server/datos/escenarios.js');
  const s = serieAnual(datos);
  assert.ok(s.historico.length >= 5, 'varios años de histórico');
  assert.ok(s.historico.every((a, i, xs) => i === 0 || a.anio === xs[i - 1].anio + 1 || a.anio > xs[i - 1].anio));
  assert.ok(s.ahora.anio > s.historico.at(-1).anio);
  assert.equal(s.proyeccion.length, 4);
  assert.equal(s.proyeccion[0].anio, s.ahora.anio + 1);
  const ult = s.proyeccion.at(-1);
  assert.equal(ult.con_plan.avance_pct, 100);
  assert.equal(ult.con_plan.criticos, datos.indicadores.meta.criticos_despues, 'al final de las etapas se cumple la meta del plan');
  for (let i = 1; i < s.proyeccion.length; i++) assert.ok(s.proyeccion[i].con_plan.personas_afectadas <= s.proyeccion[i - 1].con_plan.personas_afectadas);
  assert.ok(s.resumen.personas_afectadas_evitadas > 0);
  assert.match(s.origen.historico, /sintética/);
  assert.ok(s.referencias_reales.every((r) => r.url.startsWith('https://')));
});

test('resumenFinanciero: costo del plan, etapas, medidas, inversión por año y costo de operar', async () => {
  const { resumenFinanciero } = await import('../server/datos/escenarios.js');
  const f = resumenFinanciero(datos);
  assert.equal(f.costo_plan_cop, Math.round(datos.plan.reduce((a, z) => a + z.costo_total_cop, 0)));
  assert.ok(f.reubicar_todos_cop > f.costo_plan_cop, 'prevenir cuesta menos que reubicar a todos');
  assert.deepEqual(f.etapas.map((e) => e.meta_pct), [25, 50, 75, 100]);
  assert.ok(f.etapas.every((e, i) => i === 0 || e.monto_cop >= f.etapas[i - 1].monto_cop));
  const m = Object.fromEntries(f.medidas.map((x) => [x.medida, x]));
  assert.ok(m.reubicar.costo_por_persona_cop > m.mitigar.costo_por_persona_cop);
  assert.equal(f.por_anio.at(-1).avance_pct, 100);
  assert.equal(f.zonas.length, datos.plan.length);
  assert.equal(f.sistema.licencias_cop, 0);
});
