// Campañas con plantillas, alerta temprana urgente y agente ciudadano por SMS, WhatsApp y llamada.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import _os from 'node:os';
import _path from 'node:path';
import _fs from 'node:fs';
{
  const dir = _fs.mkdtempSync(_path.join(_os.tmpdir(), 'campanas-'));
  process.env.CLIMA_ARCHIVO = _path.join(dir, 'sin-clima.json');
  process.env.AGENTE_ARCHIVO = _path.join(dir, 'flujos.json');
  process.env.CAMPANAS_ARCHIVO = _path.join(dir, 'plantillas.json');
  globalThis.fetch = ((real) => async (url, init) => {
    if (String(url).startsWith('http://127.0.0.1')) return real(url, init);
    throw new Error('Sin red en las pruebas');
  })(globalThis.fetch);
}

const { crearRutas } = await import('../server/api/rutas.js');
const { json } = await import('../server/api/http.js');
const { crearAuth } = await import('../server/auth/index.js');
const { abrirBitacora } = await import('../server/notificaciones/almacen.js');
const { cargarTodo } = await import('../server/datos/index.js');
const { FABRICA, textoCanal, validarPlantilla } = await import('../server/campanas/plantillas.js');
const { propuestaUrgente } = await import('../server/campanas/rutas.js');
const { responderCiudadano, respuestaVoz, MENU_VOZ } = await import('../server/canales/agente-ciudadano.js');

const datos = await cargarTodo();
const BARRIO = datos.plan.find((z) => z.barrios?.length)?.barrios[0] ?? datos.inmuebles[0].barrio;
const AUTORIZADO = '+573001110001';
const SID = `AC${'a'.repeat(32)}`;
const TOKEN = 'token-ficticio-de-pruebas';
const ZOMMIA = { ZOMMIA_API_KEY: 'zk_llave_ficticia_de_pruebas', ZOMMIA_API_URL: 'https://zommia.example/api/ext/v1' };
const firmar = (url, campos) => createHmac('sha1', TOKEN).update(url + Object.keys(campos).sort().map((k) => k + campos[k]).join('')).digest('base64');

async function iniciar(t, { env: extra = {}, voz } = {}) {
  const env = { ...ZOMMIA, NOTIF_NUMEROS_PRUEBA: AUTORIZADO, ...extra };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
  const llamadas = [];
  const fetchImpl = async (url, init) => {
    llamadas.push({ url: String(url), cuerpo: JSON.parse(init.body) });
    return Response.json({ campaignId: `mcp_${llamadas.length}` }, { status: 201 });
  };
  const auth = crearAuth({ archivo: ':memory:', demo: true, cookieSegura: false });
  const sesion = async (rol) => {
    const u = await auth.almacen.crear({ usuario: rol, rol, clave: 'solo-para-pruebas' });
    const s = auth.almacen.abrirSesion(u.id, 60000);
    return { Cookie: `tp_sesion=${s.token}`, 'X-CSRF': s.csrf, 'Content-Type': 'application/json' };
  };
  const [prevencion, campo] = await Promise.all([sesion('prevencion'), sesion('campo')]);
  const almacen = abrirBitacora(':memory:');
  const manejar = crearRutas(datos, { env, fetchImpl, almacen, intervalo: 0, ...(voz ? { voz } : {}), agente: { ia: false } });
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const ctx = auth.contexto(req);
      if (!await auth.manejar(req, res, url, ctx)) await manejar(req, res, url, ctx.rol);
    } catch (e) { json(res, { error: e.message, ...e.detalles }, e.status ?? 500); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise((ok) => server.close(ok)); almacen.cerrar(); auth.almacen.cerrar(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const pedir = async (ruta, { method = 'GET', headers = prevencion, body } = {}) => {
    const r = await fetch(base + ruta, { method, headers, body: body && JSON.stringify(body) });
    const texto = await r.text();
    let data = null; try { data = JSON.parse(texto); } catch { data = texto; }
    return { status: r.status, data };
  };
  return { pedir, llamadas, prevencion, campo, env, base, almacen };
}

test('plantillas de fábrica: prevención y alerta, con texto en los tres canales y variables válidas', () => {
  assert.ok(FABRICA.some((p) => p.tipo === 'prevencion') && FABRICA.some((p) => p.tipo === 'alerta'));
  const urgente = FABRICA.find((p) => p.id === 'alerta-temprana-urgente');
  assert.equal(urgente.urgente, true);
  for (const p of FABRICA) {
    assert.deepEqual(Object.keys(p.textos).sort(), ['llamada', 'sms', 'whatsapp'], p.id);
    validarPlantilla(p); // no lanza
  }
  const sms = textoCanal('sms', 'Alerta en {barrio}: aléjese del arroyo. {linea_emergencia}', { barrio: 'Las Nieves', linea_emergencia: '123' });
  assert.equal(sms, 'Alerta en Las Nieves: alejese del arroyo. 123');
  assert.match(textoCanal('llamada', 'Llame al {linea_emergencia}.', { linea_emergencia: '123' }), /^Mensaje de la Alcaldía\. Llame al uno, dos, tres\./);
  assert.throws(() => validarPlantilla({ nombre: 'X', tipo: 'prevencion', textos: { sms: 'Hola {cedula}' } }), /Variables desconocidas/);
  assert.throws(() => validarPlantilla({ nombre: 'X', tipo: 'otro', textos: {} }), /tipo/);
});

test('plantillas por API: solo Prevención; crear, editar, restaurar la de fábrica y borrar la propia', async (t) => {
  const s = await iniciar(t);
  assert.equal((await s.pedir('/api/campanas/plantillas', { headers: s.campo })).status, 403);
  const lista = await s.pedir('/api/campanas/plantillas');
  assert.equal(lista.status, 200);
  assert.ok(lista.data.plantillas.length >= FABRICA.length);
  assert.ok('barrio' in lista.data.variables);
  const mala = await s.pedir('/api/campanas/plantillas', { method: 'POST', body: { nombre: 'Mala', tipo: 'prevencion', textos: { sms: '{telefono}' } } });
  assert.equal(mala.status, 400);
  const nueva = await s.pedir('/api/campanas/plantillas', { method: 'POST', body: { nombre: 'Simulacro', tipo: 'prevencion', textos: { sms: 'Simulacro en {barrio} el sábado.' } } });
  assert.equal(nueva.status, 201);
  assert.equal(nueva.data.fabrica, false);
  const editada = await s.pedir('/api/campanas/plantillas/fin-alerta', { method: 'PUT', body: { textos: { sms: 'Terminó la alerta en {barrio}.' } } });
  assert.equal(editada.data.editada, true);
  assert.equal(editada.data.textos.sms, 'Terminó la alerta en {barrio}.');
  const restaurada = await s.pedir('/api/campanas/plantillas/fin-alerta', { method: 'DELETE' });
  assert.equal(restaurada.data.restaurada.textos.sms, FABRICA.find((p) => p.id === 'fin-alerta').textos.sms);
  assert.equal((await s.pedir(`/api/campanas/plantillas/${nueva.data.id}`, { method: 'DELETE' })).data.borrada, nueva.data.id);
});

test('audiencia: cuenta inscritos y hogares con consentimiento por canal, sin devolver números', async (t) => {
  const s = await iniciar(t);
  s.almacen.inscribir({ telefono: '+573009998877', barrio: BARRIO, canal: 'sms' });
  const r = await s.pedir('/api/campanas/audiencia', { method: 'POST', body: { barrios: [BARRIO], canales: ['sms', 'whatsapp'] } });
  assert.equal(r.status, 200);
  assert.equal(r.data.canales.find((c) => c.canal === 'sms').inscritos, 1);
  assert.ok(!JSON.stringify(r.data).includes('9998877'));
  assert.equal((await s.pedir('/api/campanas/audiencia', { method: 'POST', body: { barrios: ['No existe'], canales: ['sms'] } })).status, 400);
});

test('borrador sin la llave del proveedor: 503 «Falta configurar» y cero envíos', async (t) => {
  const s = await iniciar(t, { env: { ZOMMIA_API_KEY: undefined } });
  const r = await s.pedir('/api/campanas/borrador', { method: 'POST', body: { plantilla: 'temporada-lluvias', barrios: [BARRIO], canales: ['sms'] } });
  assert.equal(r.status, 503);
  assert.equal(r.data.codigo, 'MENSAJERIA_SIN_CONFIGURAR');
  assert.match(r.data.error, /Falta configurar ZommIA/);
  assert.equal(s.llamadas.length, 0);
});

test('alerta temprana urgente: vista previa con el barrio, llamada primero, y solo se envía con aprobación', async (t) => {
  const s = await iniciar(t);
  const r = await s.pedir('/api/campanas/borrador', { method: 'POST', body: { plantilla: 'alerta-temprana-urgente', barrios: [BARRIO], canales: ['sms', 'whatsapp', 'llamada'] } });
  assert.equal(r.status, 201);
  assert.equal(r.data.tipo, 'campana');
  assert.equal(r.data.plantilla.urgente, true);
  assert.deepEqual(r.data.canales, ['llamada', 'sms', 'whatsapp']);
  const sms = r.data.vista_previa.find((v) => v.canal === 'sms');
  assert.ok(sms.mensaje.startsWith('PRUEBA. ALERTA TEMPRANA'));
  assert.ok(sms.mensaje.includes(BARRIO.normalize('NFD').replace(/[̀-ͯ]/g, '')));
  assert.ok(sms.mensaje.length <= 306);
  assert.ok(!/\{[a-z_]+\}/.test(sms.mensaje), 'sin variables sin reemplazar');
  assert.ok(r.data.vista_previa.find((v) => v.canal === 'llamada').configuracion, 'la llamada dice qué falta');
  assert.equal(s.llamadas.length, 0);
  // Campo no aprueba; sin sesión tampoco.
  assert.equal((await s.pedir(`/api/campanas/${r.data.id}/aprobar`, { method: 'POST', headers: s.campo })).status, 403);
  assert.equal((await s.pedir(`/api/campanas/${r.data.id}/aprobar`, { method: 'POST', headers: { 'X-Rol': 'funcionario' } })).status, 403);
  const ok = await s.pedir(`/api/campanas/${r.data.id}/aprobar`, { method: 'POST' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.aprobado_por, 'prevencion');
  assert.equal(s.llamadas.length, 1, 'solo el SMS al número autorizado (WhatsApp y llamada no están configurados)');
  assert.equal(s.llamadas[0].cuerpo.channel, 'sms');
  assert.equal(s.llamadas[0].cuerpo.contacts[0].telefono, AUTORIZADO);
  assert.equal((await s.pedir(`/api/campanas/${r.data.id}/aprobar`, { method: 'POST' })).status, 409, 'una sola vez');
  const bit = await s.pedir('/api/notificaciones');
  assert.ok(bit.data.avisos.some((a) => a.id === r.data.id && a.tipo === 'campana'));
});

test('propuesta de alerta urgente: solo zonas con lluvia real sobre el umbral; sin clima lo dice', async () => {
  const z = datos.plan.find((x) => x.barrios?.length);
  const p = await propuestaUrgente(datos, async () => [
    { id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, en_alerta: true, lluvia_mm_h: 40, umbral: 30, pronostico: { max_24h_mm_h: 45 }, actualizado_en: 'x' },
    { id_zona: 'OTRA', nombre_zona: 'Otra', en_alerta: false },
  ]);
  assert.deepEqual(p.zonas.map((x) => x.id_zona), [z.id_zona]);
  assert.ok(p.barrios.includes(z.barrios[0]));
  const sin = await propuestaUrgente(datos, async () => { const e = new Error('x'); e.detalles = { codigo: 'CLIMA_SIN_DATOS' }; throw e; });
  assert.equal(sin.disponible, false);
});

test('agente ciudadano: reglas fijas para menú, emergencia, consejos, riesgo del barrio y baja', async () => {
  const r = (texto, canal = 'sms', extra = {}) => responderCiudadano(datos, { texto, canal, ...extra }, { ia: false });
  assert.equal((await r('Hola')).intencion, 'menu');
  const em = await r('auxilio estamos atrapados por el agua');
  assert.equal(em.intencion, 'emergencia');
  assert.match(em.texto, /123/);
  const inund = await r('se esta entrando el agua a la casa que hago');
  assert.equal(inund.intencion, 'consejos_inundacion_durante');
  assert.ok(inund.texto.length <= 306 && !/[áéíóú]/.test(inund.texto), 'SMS sin tildes y en 2 segmentos');
  assert.equal((await r('como me preparo para un deslizamiento')).intencion, 'consejos_deslizamiento_antes');
  const barrio = await r(`riesgo ${BARRIO}`, 'whatsapp');
  assert.equal(barrio.intencion, 'riesgo');
  assert.equal(barrio.barrio, BARRIO);
  assert.ok(!/INM-\d|HOG-\d/.test(barrio.texto), 'nunca datos de una vivienda u hogar');
  assert.equal((await r('estoy en riesgo?', 'sms', { barrioInscrito: BARRIO })).barrio, BARRIO);
  assert.equal((await r('estoy en riesgo?')).intencion, 'pedir_barrio');
  assert.equal((await r('BAJA')).intencion, 'baja');
  assert.equal((await r('cuantos bomberos hay en la ciudad')).intencion, 'no_entendido');
  const ia = await responderCiudadano(datos, { texto: 'que es la ley 1523', canal: 'sms' },
    { preguntar: async () => ({ texto: 'La Ley 1523 crea el sistema de gestión del riesgo [1].', origen: 'fabric' }) });
  assert.equal(ia.origen, 'fabric');
  assert.ok(!ia.texto.includes('[1]'));
});

test('llamada: menú por teclado y respuestas leídas con el 123 cifra por cifra', async () => {
  assert.match(MENU_VOZ, /marque 1/);
  const v = await respuestaVoz(datos, '2');
  assert.match(v.texto, /uno, dos, tres/);
  assert.equal((await respuestaVoz(datos, '7')).intencion, 'menu');
});

test('SMS y WhatsApp entrantes: el agente contesta en el TwiML y BAJA borra la inscripción', async (t) => {
  const url = 'https://avisos.example/api/notificaciones/entrante';
  const s = await iniciar(t, { env: { NOTIF_ENTRANTES: '1', NOTIF_ENTRANTE_URL: url, TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN } });
  const tel = '+573004445566';
  s.almacen.inscribir({ telefono: tel, barrio: BARRIO, canal: 'whatsapp' });
  const enviar = (campos) => fetch(`${s.base}/api/notificaciones/entrante`, { method: 'POST', headers: { 'X-Twilio-Signature': firmar(url, campos) }, body: new URLSearchParams(campos) });
  const base = { To: 'whatsapp:+12025550100', AccountSid: SID };
  const r1 = await enviar({ ...base, From: `whatsapp:${tel}`, Body: 'estoy en riesgo?', MessageSid: `SM${'c'.repeat(32)}` });
  assert.equal(r1.status, 200);
  const x1 = await r1.text();
  assert.match(x1, /<Message>[^<]*Barrio/);
  assert.ok(x1.includes(BARRIO.replace(/&/g, '&amp;')));
  assert.equal(s.almacen.inscripcionDe(tel).barrio, BARRIO);
  const r2 = await enviar({ ...base, From: `whatsapp:${tel}`, Body: 'BAJA', MessageSid: `SM${'d'.repeat(32)}` });
  assert.match(await r2.text(), /no le enviaremos más/);
  assert.equal(s.almacen.inscripcionDe(tel), null);
});

test('llamada entrante: apagada por defecto, firma de Twilio, voz local o 503 sin el modelo', async (t) => {
  const base = 'https://avisos.example';
  let disponible = false;
  const voz = { estadoHablar: () => ({ disponible, motivo: 'Falta descargar el modelo' }), hablar: async () => ({ wav: Buffer.from('RIFFwav') }) };
  const s = await iniciar(t, { env: { NOTIF_VOZ_URL: base, TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN }, voz });
  const campos = { CallSid: `CA${'e'.repeat(32)}`, From: '+573001112233', To: '+12025550100', AccountSid: SID };
  const llamar = (ruta, c = campos, firma = firmar(base + ruta, c)) => fetch(s.base + ruta, {
    method: 'POST', headers: { 'X-Twilio-Signature': firma, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(c),
  });
  assert.equal((await llamar('/api/canales/voz/entrante')).status, 404);
  s.env.NOTIF_ENTRANTES = '1';
  assert.equal((await llamar('/api/canales/voz/entrante', campos, 'AAAAAAAAAAAAAAAAAAAAAAAAAAA=')).status, 403);
  assert.equal((await llamar('/api/canales/voz/entrante')).status, 503, 'sin voz local no se atiende con voz de la nube');
  disponible = true;
  const r = await llamar('/api/canales/voz/entrante');
  const x = await r.text();
  assert.match(x, /<Gather input="dtmf"/);
  assert.ok(!/<Say/.test(x), 'nunca <Say> (voz de la nube)');
  const audio = x.match(/<Play>https:\/\/avisos\.example(\/api\/canales\/voz\/audio\/[^<]+)<\/Play>/)[1];
  const a = await fetch(s.base + audio);
  assert.equal(a.headers.get('content-type'), 'audio/wav');
  const o = await llamar('/api/canales/voz/opcion', { ...campos, Digits: '2' });
  assert.match(await o.text(), /<Play>/);
});

test('consola de prueba del agente: solo Prevención y nunca envía', async (t) => {
  const s = await iniciar(t);
  assert.equal((await s.pedir('/api/canales/agente/probar', { method: 'POST', headers: s.campo, body: { canal: 'sms', texto: 'hola' } })).status, 403);
  const r = await s.pedir('/api/canales/agente/probar', { method: 'POST', body: { canal: 'whatsapp', texto: 'que hago si hay un incendio' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.intencion, 'consejos_incendio_forestal_antes');
  const v = await s.pedir('/api/canales/agente/probar', { method: 'POST', body: { canal: 'llamada', digito: '3' } });
  assert.match(v.data.texto, /desliz/i);
  assert.equal(s.llamadas.length, 0);
});

test('chat de la página pública: mismo agente, sin cuenta, y las alertas remiten al formulario', async (t) => {
  const s = await iniciar(t);
  const publico = { 'Content-Type': 'application/json' };
  const chat = (texto, sesion = 'sesion-de-prueba-0001') => s.pedir('/api/publico/chat', { method: 'POST', headers: publico, body: { texto, sesion } });
  assert.equal((await chat('hola', 'corta')).status, 400);
  assert.equal((await chat('  ')).status, 400);
  const menu = await chat('hola');
  assert.equal(menu.status, 200);
  assert.equal(menu.data.intencion, 'menu');
  assert.doesNotMatch(menu.data.texto, /BAJA|por aquí/);
  const fuego = await chat('que hago si hay un incendio');
  assert.equal(fuego.data.intencion, 'consejos_incendio_forestal_antes');
  const alertas = await chat('quiero recibir alertas');
  assert.equal(alertas.data.accion, 'alertas');
  assert.match((await chat('quiero reportar un caso')).data.texto, /\d\./); // empieza el trámite de reporte, como en WhatsApp
  assert.equal(s.llamadas.length, 0);
});
