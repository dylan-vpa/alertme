import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tramites-'));
process.env.REPORTES_ARCHIVO = path.join(dir, 'reportes.json');

const { cargarTodo: cargarDatos } = await import('../server/datos/index.js');

test('Chat: reportar un caso paso a paso, con radicado y sin guardar el número', async (t) => {
  if (!cargarDatos) return t.skip('sin cargador de datos');
  const datos = await cargarDatos();
  const { atenderTramite } = await import('../server/canales/tramites-chat.js');
  const { listaBarrios } = await import('../server/api/publico.js');
  const barrio = listaBarrios(datos)[0].nombre;
  const tel = '+573001756393';
  const a = (texto) => atenderTramite(datos, { texto, canal: 'whatsapp', telefono: tel });
  assert.equal((await a('quiero reportar algo')).intencion, 'reporte_tipo');
  assert.equal((await a('1')).intencion, 'reporte_barrio');
  assert.equal((await a(barrio)).intencion, 'reporte_descripcion');
  const fin = await a('lleno de basura desde ayer, mi cel 3001234567');
  assert.equal(fin.intencion, 'reporte_creado');
  const guardado = JSON.parse(fs.readFileSync(process.env.REPORTES_ARCHIVO, 'utf8')).at(-1);
  assert.equal(guardado.tipo, 'arroyo_tapado');
  assert.equal(guardado.origen, 'whatsapp');
  assert.ok(!JSON.stringify(guardado).includes('3001234567') && !JSON.stringify(guardado).includes('1756393'));
  const estado = await a(`estado ${guardado.radicado}`);
  assert.equal(estado.intencion, 'radicado');
  assert.equal(await a('hola'), null);
  assert.equal(await a('hay alerta en mi barrio?'), null);
});

test('Chat: suscribirse a alertas pide el sí explícito y luego inscribe', async (t) => {
  if (!cargarDatos) return t.skip('sin cargador de datos');
  const datos = await cargarDatos();
  const { atenderTramite } = await import('../server/canales/tramites-chat.js');
  const { listaBarrios } = await import('../server/api/publico.js');
  const barrio = listaBarrios(datos)[1].nombre;
  const inscritos = [];
  const almacen = { inscribir: (x) => inscritos.push(x) };
  const a = (texto, telefono = '+573001756393') => atenderTramite(datos, { texto, canal: 'sms', telefono, almacen });
  assert.equal((await a(`quiero recibir alertas de ${barrio}`)).intencion, 'alertas_consentimiento');
  assert.equal((await a('si acepto')).intencion, 'alertas_inscrito');
  assert.deepEqual(inscritos.map((x) => [x.telefono, x.barrio, x.canal]), [['+573001756393', barrio, 'sms']]);
  assert.equal((await a('quiero alertas', '+573013304134')).intencion, 'alertas_barrio');
  assert.equal((await a('cancelar', '+573013304134')).intencion, 'tramite_cancelado');
  assert.equal(await a('quiero alertas', 'tg:111'), null);
  assert.equal(inscritos.length, 1);
});

test('Chat: una ubicación de WhatsApp abre el reporte y lo deja verificado si cae en el barrio', async () => {
  const datos = await cargarDatos();
  const { atenderTramite } = await import('../server/canales/tramites-chat.js');
  const casas = datos.inmuebles.filter((x) => Number.isFinite(x.lon));
  const barrio = casas[0].barrio;
  const del = casas.filter((x) => x.barrio === barrio);
  const c = { lat: del.reduce((s, x) => s + x.lat, 0) / del.length, lon: del.reduce((s, x) => s + x.lon, 0) / del.length };
  const tel = '+573013304134';
  const a = (x) => atenderTramite(datos, { canal: 'whatsapp', telefono: tel, texto: '', ...x });
  assert.equal((await a({ ubicacion: c })).intencion, 'reporte_tipo');
  assert.equal((await a({ texto: '2' })).intencion, 'reporte_barrio');
  assert.equal((await a({ texto: barrio })).intencion, 'reporte_descripcion');
  assert.equal((await a({ texto: 'listo' })).intencion, 'reporte_creado');
  const g = JSON.parse(fs.readFileSync(process.env.REPORTES_ARCHIVO, 'utf8')).at(-1);
  assert.equal(g.verificacion.estado, 'verificado');
  assert.ok(!JSON.stringify(g).includes(String(c.lat).slice(0, 7)));
});
