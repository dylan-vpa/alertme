import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cargarTodo } from '../server/datos/index.js';
import { planTerritorial } from '../server/datos/territorial.js';
import { htmlFicha, textoAHtml } from '../server/documentos/ficha.js';
import { aPdf, navegador } from '../server/documentos/pdf.js';
import { htmlPlanGeneral, htmlPlanZona } from '../server/documentos/plan.js';

const datos = await cargarTodo();
const plan = planTerritorial(datos);

test('plan de una zona: documento completo con cifras, medidas, acciones y regla', () => {
  const z = datos.plan[0];
  const html = htmlPlanZona(datos, plan, z.id_zona);
  assert.match(html, /^<!doctype html>/);
  assert.ok(html.includes(z.nombre_zona) && html.includes(z.id_zona));
  for (const t of ['Qué puede pasar', 'Medidas y costo', 'Plan de acción', 'Por qué este orden', 'Conocimiento del riesgo', 'Manejo del desastre', 'datos sintéticos']) assert.ok(html.includes(t), t);
  assert.equal(htmlPlanZona(datos, plan, 'NO-EXISTE'), null);
});

test('plan territorial: trae todas las zonas y no expone inmuebles ni hogares', () => {
  const html = htmlPlanGeneral(datos, plan);
  for (const z of datos.plan) assert.ok(html.includes(z.nombre_zona), z.id_zona);
  assert.doesNotMatch(html, /INM-\d|HOG-\d/);
});

test('ficha para la familia: sin datos personales y con el texto de la IA saneado', () => {
  const x = datos.inmuebles.find((i) => i.nivel === 'critico');
  const html = htmlFicha(datos, x, 'Hola **familia**.\n\n- Uno\n- Dos\n<script>alert(1)</script>');
  assert.ok(html.includes(x.id_inmueble) && html.includes(x.barrio));
  assert.ok(html.includes('<b>familia</b>') && html.includes('<li>Uno</li>'));
  assert.ok(!html.includes('<script>alert(1)') && html.includes('&lt;script&gt;'));
  assert.doesNotMatch(html, /HOG-\d|\+57\d{6}/);
  for (const t of ['Muy alto', 'Antes', 'Durante', 'Después', 'Mochila de emergencia', '123']) assert.ok(html.includes(t), t);
  // Sin texto de la IA, la ficha trae un texto base.
  assert.ok(htmlFicha(datos, x, '').includes('Su vivienda queda en una zona'));
});

test('textoAHtml: listas, subtítulos y párrafos', () => {
  assert.equal(textoAHtml('# Título\n1. a\n2. b\n\nfin'), '<h4>Título</h4><ol><li>a</li><li>b</li></ol><p>fin</p>');
});

test('PDF: con navegador en el equipo sale un PDF; sin navegador, null', { skip: !navegador() && 'este equipo no tiene Chrome ni Edge' }, async () => {
  const pdf = await aPdf(htmlPlanZona(datos, plan, datos.plan[0].id_zona));
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 20_000);
});

test('PDF: una ruta de navegador que no existe se ignora', () => {
  assert.equal(navegador({ PDF_NAVEGADOR: '/no/existe/navegador' }), navegador({}));
});
