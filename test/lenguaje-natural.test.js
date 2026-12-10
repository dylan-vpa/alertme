// Lenguaje natural sin «/»: 45 formas de pedir presupuesto, proyección, plan de visitas, PDF, dirección y barrio.
// Reglas fijas (IA=off): si fallan aquí, en el demo dependerían de que el modelo esté cargado.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.IA = 'off';
const { cargarTodo } = await import('../server/datos/index.js');
const { crearIndices, detectarIntencion } = await import('../server/api/chat.js');

const casos = [
  // presupuesto (funcionario)
  ['funcionario', '¿Qué alcanzo a hacer con 8 mil millones?', 'simular_presupuesto'],
  ['funcionario', 'tengo 5.000 millones, ¿qué zonas atiendo?', 'simular_presupuesto'],
  ['funcionario', 'si me aprueban 12 mil millones qué hago', 'simular_presupuesto'],
  ['funcionario', 'con un presupuesto de 20.000 millones prioriza a los niños', 'simular_presupuesto'],
  ['funcionario', '¿cuánta plata necesito para bajar los críticos a la mitad?', 'simular_presupuesto'],
  ['funcionario', 'reparte 7 mil millones de la forma más eficiente', 'simular_presupuesto'],
  ['funcionario', 'qué hago con $3.000.000.000', 'simular_presupuesto'],
  ['funcionario', 'el presupuesto del año es de 15 mil millones', 'simular_presupuesto'],
  ['funcionario', 'cuánto cuesta el plan completo', 'proyectar_plan'],
  ['funcionario', 'cuánto vale ejecutar todo el plan', 'proyectar_plan'],
  // proyección
  ['funcionario', '¿Qué pasa si se aplica el plan en ZI-01?', 'proyectar_plan'],
  ['funcionario', 'qué pasaría si ejecutamos el plan', 'proyectar_plan'],
  ['funcionario', 'muéstrame el antes y después del plan en San Isidro', 'proyectar_plan'],
  ['funcionario', 'cuántas personas dejan de estar en riesgo si hacemos el plan', 'proyectar_plan'],
  ['funcionario', 'cuál es el impacto del plan en los niños y adultos mayores', 'proyectar_plan'],
  ['funcionario', 'escenario del plan en la zona de deslizamiento Alto Bonito', 'proyectar_plan'],
  ['funcionario', 'si invierto 10 mil millones qué pasa con el riesgo', 'proyectar_plan'],
  ['campo', 'qué cambia en ZD-01 si se aplica el plan', 'proyectar_plan'],
  ['funcionario', 'cuánto baja el riesgo con el plan', 'proyectar_plan'],
  // visitas campo
  ['campo', 'arma mi ruta de la semana con 10 visitas por día', 'plan_visitas'],
  ['campo', 'organiza mis visitas de mañana', 'plan_visitas'],
  ['campo', 'puedo hacer 6 visitas al día, ¿por dónde empiezo?', 'plan_visitas'],
  ['campo', '¿qué casas visito esta semana en ZD-01?', 'plan_visitas'],
  ['campo', 'cuál es mi plan', 'plan_visitas'],
  ['campo', 'hazme el recorrido de hoy', 'plan_visitas'],
  ['campo', 'somos dos y alcanzamos 12 visitas diarias', 'plan_visitas'],
  ['funcionario', 'plan de visitas para Campo en ZI-05 con 8 por día', 'plan_visitas'],
  // pdf
  ['funcionario', 'descarga el PDF del plan de San Isidro', 'descargar_plan_pdf'],
  ['campo', 'mándame el plan en pdf', 'descargar_plan_pdf'],
  ['funcionario', 'necesito imprimir el plan de gestión del riesgo de ZD-04', 'descargar_plan_pdf'],
  ['funcionario', 'genera el documento del plan de prevención', 'descargar_plan_pdf'],
  // dirección y barrio
  ['publico', '¿Cómo está la Calle 60 # 28-12?', 'consultar_direccion'],
  ['funcionario', 'qué riesgo tiene la carrera 46 # 72-10', 'consultar_direccion'],
  ['publico', 'vivo en la cra 27 no 60-15, estoy en peligro?', 'consultar_direccion'],
  ['funcionario', 'datos del barrio Rebolo', 'consultar_barrio'],
  ['funcionario', 'cómo está el barrio La Luz', 'consultar_barrio'],
  ['funcionario', 'háblame de Rebolo', 'consultar_barrio'],
  // escenarios panel / ficha
  ['funcionario', 'abre la ficha de INM-00291', 'abrir_inmueble'],
  ['funcionario', 'abre el panel de escenarios', 'abrir_panel'],
  ['funcionario', 'llévame al plan territorial', 'abrir_panel|plan_territorial'],
  ['funcionario', 'quiero subir una muestra nueva', 'abrir_panel'],
  ['funcionario', '¿qué zonas atiendo primero?', 'prioridades'],
  ['funcionario', 'cuál es el orden de atención', 'prioridades'],
  ['campo', 'qué zonas son prioritarias', 'prioridades'],
  ['funcionario', 'abre el simulador de presupuesto', 'abrir_panel'],
];


test('el chat entiende 45 formas de pedir las herramientas sin «/»', async () => {
  const idx = crearIndices(await cargarTodo());
  const fallos = [];
  for (const [rol, t, esperado] of casos) {
    const r = detectarIntencion(t, idx, rol);
    const got = r.llamada?.herramienta ?? r.intencion;
    const bien = esperado.split('|').includes(got) || (/abrir_panel/.test(esperado) && got === 'agente');
    if (!bien) fallos.push(`${rol}: «${t}» → ${got} (esperaba ${esperado})`);
  }
  assert.deepEqual(fallos, []);
});

test('la meta se traduce en monto y la zona se toma por su nombre', async () => {
  const idx = crearIndices(await cargarTodo());
  const m = detectarIntencion('¿cuánta plata necesito para bajar los críticos a la mitad?', idx, 'funcionario');
  assert.equal(m.llamada.argumentos.meta, '50');
  const z = detectarIntencion('muéstrame el antes y después del plan en San Isidro', idx, 'funcionario');
  assert.equal(z.llamada.argumentos.id_zona, 'ZI-01');
  const v = detectarIntencion('somos dos y alcanzamos 12 visitas diarias', idx, 'campo');
  assert.equal(v.llamada.argumentos.visitas_dia, '12');
});
