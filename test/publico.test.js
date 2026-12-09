// Privacidad de la API pública de la landing (Ley 1581 de 2012): solo agregados por barrio o zona.
// Usa los datos reales del sample (cargarTodo) y recorre TODAS las respuestas públicas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// La lluvia vigente sale de Open-Meteo: en estas pruebas no hay red ni descarga guardada (CLIMA_SIN_DATOS),
// y los flujos del agente viven en un directorio temporal.
import _os from 'node:os';
import _path from 'node:path';
import _fs from 'node:fs';
{
  const dir = _fs.mkdtempSync(_path.join(_os.tmpdir(), 'publico-'));
  process.env.CLIMA_ARCHIVO = _path.join(dir, 'sin-clima.json');
  process.env.AGENTE_ARCHIVO = _path.join(dir, 'flujos.json');
  globalThis.fetch = async () => { throw new Error('Sin red en las pruebas'); };
}

import { cargarTodo } from '../server/datos/index.js';
import { crearRutas } from '../server/api/rutas.js';
import { listaBarrios, nivelesZona, resumenBarrio, resumenZona, inscribirAlertas, MINIMO_DESGLOSE } from '../server/api/publico.js';
import { horaPico } from '../server/api/alertas.js';
import { abrirBitacora } from '../server/notificaciones/almacen.js';

const datos = await cargarTodo();

/** Busca en cualquier profundidad lo que nunca debe salir al público. */
function prohibidos(obj) {
  const texto = JSON.stringify(obj);
  const malos = [];
  if (/INM-\d+/i.test(texto)) malos.push('id INM-');
  if (/HOG-\d+/i.test(texto)) malos.push('id HOG-');
  const claves = new Set();
  (function rec(o) {
    if (Array.isArray(o)) o.forEach(rec);
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { claves.add(k); rec(v); }
  })(obj);
  for (const k of ['id_inmueble', 'id_hogar', 'hogares', 'lat', 'lon', 'latitud', 'longitud', 'coordinates', 'telefono', 'telefono_enmascarado', 'grupo_sisben', 'tenencia', 'puntaje', 'expuestas'])
    if (claves.has(k)) malos.push(`clave ${k}`);
  // Ningún teléfono completo de 10 dígitos.
  if (/\b3\d{9}\b/.test(texto)) malos.push('teléfono');
  // Ninguna coordenada de vivienda del sample (6 decimales) aparece en la respuesta.
  for (const x of datos.inmuebles.slice(0, 200)) if (texto.includes(String(x.lat)) && String(x.lat).length > 6) { malos.push(`lat de ${x.id_inmueble}`); break; }
  return malos;
}

test('la lista de barrios trae solo nombre y localidad', () => {
  const l = listaBarrios(datos);
  assert.ok(l.length >= 20);
  for (const b of l) assert.deepEqual(Object.keys(b).sort(), ['localidad', 'nombre']);
  assert.deepEqual(prohibidos(l), []);
});

test('ningún resumen de barrio devuelve inmuebles, hogares ni coordenadas', async () => {
  for (const { nombre } of listaBarrios(datos)) {
    for (const fh of [null, horaPico(datos).fecha_hora]) {
      const r = await resumenBarrio(datos, nombre, fh);
      assert.ok(r, nombre);
      assert.deepEqual(prohibidos(r), [], nombre);
      assert.ok(['muy_alto', 'alto', 'medio', 'bajo'].includes(r.nivel));
      assert.ok(r.consejos.length >= 1 && r.consejos.every((c) => c.antes.length && c.durante.length && c.despues.length));
      assert.ok(r.fuentes.some((f) => /gestiondelriesgo\.gov\.co/.test(f.url)), 'cita a la UNGRD');
    }
  }
});

test('niveles por zona: solo id de zona y nivel', () => {
  const l = nivelesZona(datos);
  assert.equal(l.length, datos.plan.length);
  for (const z of l) assert.deepEqual(Object.keys(z).sort(), ['id_zona', 'nivel']);
  assert.deepEqual(prohibidos(l), []);
});

test('ningún resumen de zona devuelve inmuebles, hogares ni coordenadas', async () => {
  for (const z of datos.plan) assert.deepEqual(prohibidos(await resumenZona(datos, z.id_zona)), [], z.id_zona);
});

test('las cifras del barrio cuadran con los datos (y la búsqueda ignora tildes y mayúsculas)', async () => {
  const r = await resumenBarrio(datos, 'villa paraiso');
  assert.equal(r.barrio, 'Villa Paraíso');
  const xs = datos.inmuebles.filter((x) => x.barrio === 'Villa Paraíso');
  assert.equal(r.viviendas, xs.length);
  assert.equal(r.personas, xs.reduce((s, x) => s + x.num_personas, 0));
  assert.equal(Object.values(r.por_nivel).reduce((a, b) => a + b, 0), xs.length);
  assert.equal(await resumenBarrio(datos, 'No Existe'), null);
});

test('la hora pico pone en alerta al menos una zona', async () => {
  const resumenes = await Promise.all(listaBarrios(datos).map(({ nombre }) => resumenBarrio(datos, nombre, horaPico(datos).fecha_hora)));
  const algun = resumenes.some((r) => r.en_alerta);
  assert.ok(algun);
});

test('barrio con muy pocas viviendas: sin desglose', async () => {
  const pocos = { ...datos, inmuebles: datos.inmuebles.filter((x) => x.barrio === 'El Carmen').slice(0, MINIMO_DESGLOSE - 1) };
  const r = await resumenBarrio(pocos, 'El Carmen');
  assert.equal(r.desglose_suprimido, true);
  assert.equal(r.viviendas, null);
  assert.equal(r.por_nivel, null);
  assert.ok(r.zonas.every((z) => !('viviendas' in z)));
});

test('inscripción a alertas: exige consentimiento y no devuelve el número', () => {
  assert.throws(() => inscribirAlertas(datos, { barrio: 'Las Garzas', canal: 'whatsapp', telefono: '3001234567' }), /Ley 1581/);
  assert.throws(() => inscribirAlertas(datos, { barrio: 'Las Garzas', canal: 'fax', telefono: '3001234567', consentimiento: true }), /canal/);
  assert.throws(() => inscribirAlertas(datos, { barrio: 'Las Garzas', canal: 'sms', telefono: '123', consentimiento: true }), /celular/);
  const almacen = abrirBitacora(':memory:');
  const ok = inscribirAlertas(datos, { barrio: 'las garzas', canal: 'whatsapp', telefono: '300 123 4567', consentimiento: true }, almacen);
  assert.equal(ok.inscrito, true);
  assert.equal(ok.barrio, 'Las Garzas');
  assert.doesNotMatch(JSON.stringify(ok), /3001234567|simulad/i);
  assert.match(ok.mensaje, /WhatsApp no está habilitado/, 'sin plantilla de Meta lo dice y sugiere SMS');
  assert.deepEqual(almacen.inscritos(['Las Garzas']).map((r) => ({ ...r })), [{ telefono: '+573001234567', barrio: 'Las Garzas', canal: 'whatsapp' }]);
  inscribirAlertas(datos, { barrio: 'Las Garzas', canal: 'sms', telefono: '3001234567', consentimiento: true }, almacen);
  assert.equal(almacen.inscritos(['Las Garzas']).length, 1, 'el mismo número en el mismo barrio se actualiza, no se duplica');
  assert.deepEqual(almacen.inscritos(['Otro barrio']), []);
});

test('por HTTP: las rutas públicas responden sin X-Rol y sin datos personales', async () => {
  const manejar = crearRutas(datos);
  const pedir = async (metodo, ruta, body) => {
    const url = new URL(`http://x${ruta}`);
    const req = { method: metodo, headers: {}, on(ev, fn) { if (ev === 'data' && body) fn(JSON.stringify(body)); if (ev === 'end') fn(); return this; } };
    let status = 200, cuerpo = '';
    const res = { statusCode: 200, headersSent: false, setHeader() {}, writeHead(s) { status = s; this.headersSent = true; }, end(b) { cuerpo = b ?? ''; } };
    try { await manejar(req, res, url, 'publico'); } catch (e) { return { status: e.status || 500, json: { error: e.message } }; }
    return { status, json: cuerpo ? JSON.parse(cuerpo) : null };
  };
  const b = await pedir('GET', '/api/publico/barrio?nombre=Alto%20Bonito');
  assert.equal(b.status, 200);
  assert.deepEqual(prohibidos(b.json), []);
  assert.equal((await pedir('GET', '/api/publico/barrio?nombre=Narnia')).status, 404);
  assert.equal((await pedir('GET', '/api/publico/barrio')).status, 400);
  const c = await pedir('GET', '/api/publico/consejos');
  assert.equal(c.json.consejos.length, 3);
  assert.deepEqual(prohibidos(c.json), []);
  const z = await pedir('GET', '/api/publico/zona?id=ZD-01');
  assert.equal(z.status, 200);
  assert.deepEqual(prohibidos(z.json), []);
  assert.equal((await pedir('POST', '/api/publico/alertas', { barrio: 'Alto Bonito', canal: 'sms', telefono: '3001234567' })).status, 400);
});
