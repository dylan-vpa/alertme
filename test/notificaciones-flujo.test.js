import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { crearRutas } from '../server/api/rutas.js';
import { json } from '../server/api/http.js';
import { crearAuth } from '../server/auth/index.js';
import { abrirBitacora } from '../server/notificaciones/almacen.js';
import { cargarTodo } from '../server/datos/index.js';
import { configurarNotificaciones, enviar, LLAMADAS_DESACTIVADAS, PLANTILLA_WHATSAPP } from '../server/notificaciones/proveedores.js';
import { construirPeticionZommia, consultarZommia, MAX_MENSAJE_LLAMADA } from '../server/notificaciones/proveedores/zommia.js';

const AUTORIZADO = '+573001110001';
const SEGUNDO = '+573001110002';
const AJENO = '+573001110009';
const LLAVE = 'zk_llave_ficticia_de_pruebas';
const SID = `AC${'a'.repeat(32)}`;
const TOKEN = 'token-ficticio-de-pruebas';
const API = '/api/notificaciones';
const TELEFONOS = [AUTORIZADO, AJENO, '+573001110003', '+573001110004'];
const ZOMMIA = { ZOMMIA_API_KEY: LLAVE, ZOMMIA_API_URL: 'https://zommia.example/api/ext/v1' };

function padron(telefonos = TELEFONOS, contactosSinteticos = false) {
  return {
    plan: [{ id_zona: 'Z1', nombre_zona: 'Sector de prueba' }],
    zonas: { type: 'FeatureCollection', features: [] },
    inmuebles: [{ id_inmueble: 'INM-00001', nivel: 'alto', id_zona: 'Z1' }],
    hogares: telefonos.map((_, i) => ({
      id_hogar: `HOG-${i + 1}`, id_inmueble: 'INM-00001', acepta_notificaciones: i !== 3,
      canal_contacto_preferido: i === 2 ? 'WhatsApp' : 'SMS',
    })),
    contactosSinteticos,
    telefonosNotificacion: new Map(telefonos.map((n, i) => [`HOG-${i + 1}`, n])),
  };
}

async function iniciar(t, opciones = {}) {
  const env = { ...ZOMMIA, NOTIF_NUMEROS_PRUEBA: `${AUTORIZADO}, ${SEGUNDO}`, ...opciones.env };
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete env[k];
  const llamadas = [];
  let n = 0;
  const fetchImpl = async (url, init) => {
    llamadas.push({ url: String(url), init, cuerpo: typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
    return opciones.respuesta?.(url, init) ?? Response.json({ campaignId: `mcp_${++n}`, queued: 1, skipped: [] }, { status: 201 });
  };
  const auth = crearAuth({ archivo: ':memory:', demo: true, cookieSegura: false });
  const sesion = async (rol) => {
    const u = await auth.almacen.crear({ usuario: rol, rol, clave: 'solo-para-pruebas' });
    const s = auth.almacen.abrirSesion(u.id, 60000);
    return { Cookie: `tp_sesion=${s.token}`, 'X-CSRF': s.csrf };
  };
  const [prevencion, campo] = await Promise.all([sesion('prevencion'), sesion('campo')]);
  const almacen = abrirBitacora(':memory:');
  const manejar = crearRutas(opciones.datos ?? padron(), { env, fetchImpl, almacen, intervalo: 0 });
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const ctx = auth.contexto(req);
      if (!await auth.manejar(req, res, url, ctx)) await manejar(req, res, url, ctx.rol);
    } catch (e) {
      json(res, { error: e.message, ...e.detalles }, e.status ?? 500);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((ok) => server.close(ok));
    almacen.cerrar();
    auth.almacen.cerrar();
  });
  const base = `http://127.0.0.1:${server.address().port}${API}`;
  async function pedir(ruta = '', { method = 'GET', headers = prevencion, body } = {}) {
    const r = await fetch(base + ruta, { method, headers, body });
    return { status: r.status, retry: r.headers.get('Retry-After'), data: await r.json() };
  }
  const borrador = () => pedir('/borrador', {
    method: 'POST', headers: { ...prevencion, 'Content-Type': 'application/json' },
    body: JSON.stringify(opciones.seleccion ?? { id_zona: 'Z1', nivel: 'alto' }),
  });
  const post = (id, accion, headers) => pedir(`/${id}/${accion}`, { method: 'POST', headers });
  return { pedir, post, borrador, llamadas, campo, prevencion, env, base, almacen };
}

test('webhook SMS: apagado por defecto, verifica URL y formulario firmados y deduplica', async (t) => {
  const url = `https://avisos.example${API}/entrante?origen=sms`;
  const s = await iniciar(t, { env: { NOTIF_ENTRANTE_URL: url, TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN } });
  const campos = { To: '+12025550100', Body: 'Texto privado de prueba', From: AUTORIZADO, MessageSid: `SM${'b'.repeat(32)}`, AccountSid: SID };
  const firma = createHmac('sha1', TOKEN).update(url + Object.keys(campos).sort().map((k) => k + campos[k]).join('')).digest('base64');
  const post = (body, firmaTwilio = firma) => fetch(`${s.base}/entrante?origen=sms`, {
    method: 'POST', headers: { 'X-Twilio-Signature': firmaTwilio }, body: new URLSearchParams(body),
  });
  assert.equal((await post(campos)).status, 404);
  s.env.NOTIF_ENTRANTES = '1';
  assert.equal((await post(campos, 'inválida')).status, 403);
  assert.equal((await post({ ...campos, Body: 'Cambio' })).status, 403);
  for (let i = 0; i < 2; i++) {
    const r = await post(campos);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /<Response><Message>[^<]+<\/Message><\/Response>/); // responde el agente ciudadano
  }
  const { data } = await s.pedir();
  assert.equal(data.sms_entrantes.length, 1);
  assert.match(data.sms_entrantes[0].telefono, /\*/);
  assert.ok(!JSON.stringify(data).includes(campos.Body));
  assert.equal(s.llamadas.length, 0);
});

test('sin credenciales: MENSAJERIA_SIN_CONFIGURAR con la lista de variables y cero fetch', async (t) => {
  const s = await iniciar(t, { env: { ZOMMIA_API_KEY: undefined, NOTIF_NUMEROS_PRUEBA: undefined } });
  const { status, data } = await s.borrador();
  assert.equal(status, 503);
  assert.equal(data.codigo, 'MENSAJERIA_SIN_CONFIGURAR');
  assert.ok(data.faltantes.includes('ZOMMIA_API_KEY'));
  assert.ok(data.faltantes.includes('NOTIF_NUMEROS_PRUEBA'));
  assert.ok(!data.faltantes.includes('NOTIF_LLAMADAS_ZOMMIA'));
  assert.equal(s.llamadas.length, 0);
});

test('solo existen los modos prueba y real: cualquier otro valor queda en prueba', () => {
  assert.equal(configurarNotificaciones({ NOTIF_MODO: 'simulado' }).modo, 'prueba');
  assert.equal(configurarNotificaciones({}).modo, 'prueba');
  assert.equal(configurarNotificaciones({ NOTIF_MODO: 'real' }).modo, 'real');
});

test('prueba: sin aprobación no hay envío; Campo y Ciudadanía reciben 403; solo SMS a los números autorizados', async (t) => {
  const s = await iniciar(t);
  const { status, data } = await s.borrador();
  assert.equal(status, 201);
  assert.equal(data.modo, 'prueba');
  assert.equal(data.numeros_prueba, 2);
  assert.equal(data.destinatarios, 3);
  assert.equal(data.intentos, 2);
  const porCanal = Object.fromEntries(data.vista_previa.map((c) => [c.canal, c]));
  assert.equal(porCanal.whatsapp.configuracion, PLANTILLA_WHATSAPP);
  assert.equal(porCanal.llamada.configuracion, LLAMADAS_DESACTIVADAS);
  assert.equal(porCanal.sms.configuracion, null);
  assert.equal(s.llamadas.length, 0);
  assert.equal((await s.post(data.id, 'aprobar', s.campo)).status, 403);
  assert.equal((await s.post(data.id, 'aprobar', {})).status, 403);
  assert.equal((await s.post(data.id, 'aprobar', { 'X-Rol': 'publico' })).status, 403);
  assert.equal((await s.post(data.id, 'aprobar', { 'X-Rol': 'funcionario' })).status, 403);
  assert.equal((await s.post(data.id, 'aprobar', { Cookie: s.prevencion.Cookie })).status, 403);
  assert.equal((await s.pedir('', { headers: {} })).status, 403);
  assert.equal(s.llamadas.length, 0);
  const resultados = await Promise.all([s.post(data.id, 'aprobar'), s.post(data.id, 'aprobar')]);
  assert.deepEqual(resultados.map((r) => r.status).sort(), [200, 409]);
  assert.equal(s.llamadas.length, 2);
  for (const { url, init, cuerpo } of s.llamadas) {
    assert.equal(url, 'https://zommia.example/api/ext/v1/message-campaigns');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, `Bearer ${LLAVE}`);
    assert.equal(init.redirect, 'error');
    assert.equal(cuerpo.channel, 'sms');
    assert.equal(cuerpo.body, '{{mensaje}}');
    assert.ok(cuerpo.perMinute >= 1 && cuerpo.perMinute <= 120);
    assert.equal(cuerpo.contacts.length, 1);
    assert.ok(cuerpo.contacts[0].mensaje.startsWith('PRUEBA. '));
  }
  assert.deepEqual(s.llamadas.map(({ cuerpo }) => cuerpo.contacts[0].telefono).sort(), [AUTORIZADO, SEGUNDO]);
  const [aviso] = (await s.pedir()).data.avisos;
  assert.equal(aviso.aprobado_por, 'prevencion');
  const sms = aviso.resultados.filter((r) => r.canal === 'sms');
  assert.deepEqual(sms.map((r) => r.estado), ['en_cola', 'en_cola']);
  assert.ok(aviso.resultados.filter((r) => r.canal !== 'sms').every((r) => r.estado === 'rechazado'));
  const publico = JSON.stringify(aviso);
  assert.ok([AUTORIZADO, SEGUNDO, AJENO].every((n) => !publico.includes(n.slice(1))));
  assert.doesNotMatch(publico, /INM-|HOG-|zk_|mcp_/);
  const otro = await s.borrador();
  assert.equal((await s.post(otro.data.id, 'cancelar')).data.estado, 'cancelado');
  assert.equal((await s.post(otro.data.id, 'aprobar')).status, 409);
  assert.equal(s.llamadas.length, 2);
});

test('prueba: un número no autorizado se rechaza sin llamar al proveedor', async () => {
  const config = configurarNotificaciones({ ...ZOMMIA, NOTIF_NUMEROS_PRUEBA: AUTORIZADO });
  let llamadas = 0;
  const fetchImpl = async () => { llamadas++; return Response.json({ campaignId: 'mcp_1', queued: 1 }, { status: 201 }); };
  await assert.rejects(enviar({ canal: 'sms', destino: AJENO, mensaje: 'x' }, { config, fetchImpl }), /no está autorizado/);
  assert.equal(llamadas, 0);
  assert.deepEqual(await enviar({ canal: 'sms', destino: AUTORIZADO, mensaje: 'x' }, { config, fetchImpl }), { id: 'mcp_1', estado: 'en_cola' });
  await assert.rejects(enviar({ canal: 'llamada', destino: AUTORIZADO, mensaje: 'x' }, { config, fetchImpl }), (e) => e.detalles?.codigo === 'MENSAJERIA_SIN_CONFIGURAR');
  await assert.rejects(enviar({ canal: 'whatsapp', destino: AUTORIZADO, mensaje: 'x' }, { config, fetchImpl }), (e) => e.message === PLANTILLA_WHATSAPP);
  assert.equal(llamadas, 1);
});

test('prueba: el tope diario NOTIF_TOPE_DIARIO limita los envíos del día', async (t) => {
  const s = await iniciar(t, { env: { NOTIF_TOPE_DIARIO: '3', NOTIF_NUMEROS_PRUEBA: `${AUTORIZADO},${SEGUNDO}` } });
  const primero = await s.borrador();
  assert.equal(primero.data.limite, 3);
  assert.equal((await s.post(primero.data.id, 'aprobar')).status, 200);
  const segundo = await s.borrador();
  assert.equal(segundo.data.intentos, 1);
  const aprobado = await s.post(segundo.data.id, 'aprobar');
  assert.equal(aprobado.data.resultados.filter((r) => /tope diario/.test(r.motivo ?? '')).length, 1);
  assert.equal(s.llamadas.length, 3);
});

test('la muestra sintética nunca recibe avisos en modo real', async (t) => {
  const datos = await cargarTodo();
  assert.equal(datos.contactosSinteticos, true);
  assert.equal(datos.telefonosNotificacion.size, 0);
  const s = await iniciar(t, { datos: padron(TELEFONOS, true), env: { NOTIF_MODO: 'real', NOTIF_REAL_CONFIRMADO: '1' } });
  const { data } = await s.borrador();
  const aprobado = await s.post(data.id, 'aprobar');
  assert.match(aprobado.data.resultados[0].motivo, /datos sintéticos/);
  assert.equal(s.llamadas.length, 0);
});

test('real: exige confirmación del sistema y envía a los hogares con consentimiento', async (t) => {
  const s = await iniciar(t, { env: { NOTIF_MODO: 'real', NOTIF_NUMEROS_PRUEBA: undefined } });
  const { data } = await s.borrador();
  assert.equal(data.requiere_confirmacion, true);
  assert.equal((await s.post(data.id, 'aprobar')).status, 409);
  s.env.NOTIF_REAL_CONFIRMADO = '1';
  assert.equal((await s.post(data.id, 'aprobar')).status, 409);
  assert.equal(s.llamadas.length, 0);
  const vigente = await s.borrador();
  const aprobado = await s.post(vigente.data.id, 'aprobar');
  assert.equal(aprobado.status, 200);
  // Dos hogares por SMS; el de WhatsApp queda sin enviar por falta de plantilla.
  assert.deepEqual(s.llamadas.map(({ cuerpo }) => cuerpo.contacts[0].telefono), [AUTORIZADO, AJENO]);
  assert.equal(aprobado.data.resultados.find((r) => r.canal === 'whatsapp').motivo, PLANTILLA_WHATSAPP);
});

test('errores del proveedor saneados (400 y 429) y límite de aprobaciones por minuto', async (t) => {
  let estado = 400;
  const s = await iniciar(t, {
    env: { NOTIF_TOPE_DIARIO: '100' },
    respuesta: () => estado === 429 ? new Response('Too many requests', { status: 429 })
      : Response.json({ success: false, error: `clave ${LLAVE} inválida` }, { status: 400 }),
  });
  for (let i = 0; i < 3; i++) {
    if (i === 2) estado = 429;
    const { data } = await s.borrador();
    const aprobado = await s.post(data.id, 'aprobar');
    assert.equal(aprobado.status, 200);
    const sms = aprobado.data.resultados.filter((r) => r.canal === 'sms');
    assert.ok(sms.every((r) => r.estado === 'error'));
    assert.match(sms[0].motivo, i === 2 ? /límite de peticiones/ : /HTTP 400/);
    assert.ok(!JSON.stringify(aprobado).includes(LLAVE));
  }
  const { data } = await s.borrador();
  const bloqueado = await s.post(data.id, 'aprobar');
  assert.equal(bloqueado.status, 429);
  assert.equal(bloqueado.retry, '60');
  assert.equal(s.llamadas.length, 6);
});

test('ZommIA: llamada por /call-campaigns con agentId y mensaje de máximo 300 caracteres, solo si se activa', async () => {
  const largo = 'Mensaje de la Alcaldía. '.repeat(30);
  const { ruta, cuerpo } = construirPeticionZommia('llamada', { destino: AUTORIZADO, mensaje: largo, config: { agente: 'agente-1' } });
  assert.equal(ruta, '/call-campaigns');
  assert.equal(cuerpo.agentId, 'agente-1');
  assert.ok(cuerpo.contacts[0].mensaje.length <= MAX_MENSAJE_LLAMADA);
  assert.equal(cuerpo.contacts[0].telefono, AUTORIZADO);
  const apagada = configurarNotificaciones({ ...ZOMMIA, ZOMMIA_AGENT_ID: 'agente-1', NOTIF_NUMEROS_PRUEBA: AUTORIZADO });
  assert.deepEqual(apagada.faltantes.llamada, ['NOTIF_LLAMADAS_ZOMMIA']);
  const sinAgente = configurarNotificaciones({ ...ZOMMIA, NOTIF_LLAMADAS_ZOMMIA: '1', NOTIF_NUMEROS_PRUEBA: AUTORIZADO });
  assert.deepEqual(sinAgente.faltantes.llamada, ['ZOMMIA_AGENT_ID']);
  const config = configurarNotificaciones({ ...ZOMMIA, NOTIF_LLAMADAS_ZOMMIA: '1', ZOMMIA_AGENT_ID: 'agente-1', NOTIF_NUMEROS_PRUEBA: AUTORIZADO });
  const pedidas = [];
  const r = await enviar({ canal: 'llamada', destino: AUTORIZADO, mensaje: largo }, {
    config, fetchImpl: async (url, init) => { pedidas.push([String(url), JSON.parse(init.body)]); return Response.json({ campaignId: 'vcp_1' }, { status: 201 }); },
  });
  assert.deepEqual(r, { id: 'vcp_1', estado: 'en_cola' });
  assert.equal(pedidas[0][0], 'https://zommia.example/api/ext/v1/call-campaigns');
});

test('ZommIA: estado por polling de GET /campaigns/:cid y GET /calls/:id', async () => {
  const config = { base: 'https://zommia.example/api/ext/v1', llave: LLAVE };
  const urls = [];
  const fetchImpl = async (url, init) => {
    urls.push(String(url));
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.Authorization, `Bearer ${LLAVE}`);
    if (String(url).endsWith('/calls/call_9')) return Response.json({ status: 'completed' });
    if (String(url).includes('vcp_')) return Response.json({ contacts: [{ callId: 'call_9' }] });
    return Response.json({ contacts: [{ status: 'delivered' }] });
  };
  assert.equal(await consultarZommia({ id: 'mcp_1', canal: 'sms' }, config, fetchImpl), 'entregado');
  assert.equal(await consultarZommia({ id: 'vcp_1', canal: 'llamada' }, config, fetchImpl), 'completado');
  assert.deepEqual(urls, [`${config.base}/campaigns/mcp_1`, `${config.base}/campaigns/vcp_1`, `${config.base}/calls/call_9`]);
});

test('ZOMMIA_API_URL solo admite HTTPS', () => {
  assert.ok(configurarNotificaciones({ ...ZOMMIA, ZOMMIA_API_URL: 'http://zommia.example' }).faltantes.sms.includes('ZOMMIA_API_URL'));
  assert.equal(configurarNotificaciones({ ZOMMIA_API_KEY: LLAVE }).zommia.base, 'https://sales.ikoodi.com/api/ext/v1');
});

test('SMS por Sendblue o Twilio como alternativa', async () => {
  const pedidas = [];
  const fetchImpl = async (url, init) => {
    pedidas.push({ url: String(url), init });
    return String(url).includes('sendblue') ? Response.json({ message_handle: 'sb-1', status: 'QUEUED' })
      : Response.json({ sid: `SM${'c'.repeat(32)}`, status: 'queued' }, { status: 201 });
  };
  const sendblue = configurarNotificaciones({ NOTIF_PROVEEDOR_SMS: 'sendblue', SENDBLUE_API_KEY_ID: 'id', SENDBLUE_API_SECRET: 'secreto', NOTIF_NUMEROS_PRUEBA: AUTORIZADO });
  assert.deepEqual(await enviar({ canal: 'sms', destino: AUTORIZADO, mensaje: 'Hola' }, { config: sendblue, fetchImpl }), { id: 'sb-1', estado: 'en_cola' });
  assert.equal(pedidas[0].url, 'https://api.sendblue.co/api/send-message');
  assert.deepEqual(JSON.parse(pedidas[0].init.body), { number: AUTORIZADO, content: 'Hola' });
  const twilio = configurarNotificaciones({ NOTIF_PROVEEDOR_SMS: 'twilio', TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN, TWILIO_FROM_SMS: '+12025550100', NOTIF_NUMEROS_PRUEBA: AUTORIZADO });
  assert.equal((await enviar({ canal: 'sms', destino: AUTORIZADO, mensaje: 'Hola' }, { config: twilio, fetchImpl })).estado, 'aceptado');
  assert.match(pedidas[1].url, /^https:\/\/api\.twilio\.com\//);
  assert.deepEqual(configurarNotificaciones({ NOTIF_PROVEEDOR_SMS: 'sendblue', NOTIF_NUMEROS_PRUEBA: AUTORIZADO }).faltantes.sms, ['SENDBLUE_API_KEY_ID', 'SENDBLUE_API_SECRET']);
});

test('el texto sale de la plantilla local del flujo «Aviso a hogares», con PRUEBA delante en modo prueba', async (t) => {
  const s = await iniciar(t);
  const { status, data } = await s.borrador();
  assert.equal(status, 201);
  const sms = data.vista_previa.find((c) => c.canal === 'sms');
  assert.match(sms.mensaje, /^PRUEBA\. Gestion del Riesgo: su vivienda esta en la zona "Sector de prueba"/);
  assert.doesNotMatch(sms.mensaje, /[áéíóú]/, 'el SMS va sin tildes');
  assert.equal(typeof data.plantilla_version, 'number');
});

test('real: los ciudadanos inscritos en los barrios de la zona reciben el aviso aprobado', async (t) => {
  const datos = { ...padron([], true), plan: [{ id_zona: 'Z1', nombre_zona: 'Sector de prueba', barrios: ['Barrio Uno'] }] };
  const s = await iniciar(t, { datos, env: { NOTIF_MODO: 'real', NOTIF_REAL_CONFIRMADO: '1', NOTIF_NUMEROS_PRUEBA: undefined } });
  s.almacen.inscribir({ telefono: SEGUNDO, barrio: 'Barrio Uno', canal: 'sms' });
  s.almacen.inscribir({ telefono: AJENO, barrio: 'Otro barrio', canal: 'sms' });
  const { data } = await s.borrador();
  assert.equal(data.inscritos, 1);
  assert.ok(!JSON.stringify(data).includes(SEGUNDO), 'el número inscrito no sale en la respuesta');
  const aprobado = await s.post(data.id, 'aprobar');
  assert.equal(aprobado.status, 200);
  assert.deepEqual(s.llamadas.map(({ cuerpo }) => cuerpo.contacts[0].telefono), [SEGUNDO]);
  assert.doesNotMatch(s.llamadas[0].cuerpo.contacts[0].mensaje, /^PRUEBA/);
});

test('ZommIA 429 con su propio cuerpo: el motivo dice cuándo reintentar', async (t) => {
  const s = await iniciar(t, { respuesta: () => Response.json({ error: 'rate_limited', retryAfter: 30 }, { status: 429 }) });
  const { data } = await s.borrador();
  const aprobado = await s.post(data.id, 'aprobar');
  const sms = aprobado.data.resultados.filter((r) => r.canal === 'sms');
  assert.ok(sms.length && sms.every((r) => r.estado === 'error' && /Reintente en 30 s/.test(r.motivo)));
});
