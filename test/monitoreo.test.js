import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cargarTodo } from '../server/datos/index.js';
import { correrCiclo } from '../server/monitoreo/ciclo.js';
import { buscarPredios } from '../server/monitoreo/rutas.js';
import { planTerritorial } from '../server/datos/territorial.js';
import { abrirBitacora } from '../server/notificaciones/almacen.js';
import { configurarNotificaciones, enviar } from '../server/notificaciones/proveedores.js';
import { recibirSendblue } from '../server/notificaciones/sendblue-entrante.js';
import { fechaDemo } from '../server/integraciones/index.js';

// La alerta se evalúa con los datos de muestra en la fecha de la demo (sin red): el clima en tiempo real queda apagado.
process.env.CLIMA_TIEMPO_REAL = '0';
const MIO = '+573001110001';
const SID = `AC${'0'.repeat(32)}`;
const ENV = {
  NOTIF_MODO: 'prueba', NOTIF_NUMEROS_PRUEBA: MIO,
  NOTIF_PROVEEDOR_SMS: 'sendblue', SENDBLUE_API_KEY_ID: 'id-ficticio', SENDBLUE_API_SECRET: 'secreto-ficticio', SENDBLUE_FROM_NUMBER: '+16465550100',
  NOTIF_PROVEEDOR_WHATSAPP: 'twilio', TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: 'token-ficticio', TWILIO_FROM_WHATSAPP: '+14155238886',
};

function proveedorFalso() {
  const llamadas = [];
  const fetchImpl = async (url, o) => {
    llamadas.push({ url: String(url), headers: o.headers, body: String(o.body) });
    const sendblue = String(url).includes('sendblue');
    return new Response(JSON.stringify(sendblue ? { message_handle: 'sb-1', status: 'QUEUED', service: 'SMS' } : { sid: 'SM1', status: 'queued' }),
      { status: sendblue ? 200 : 201, headers: { 'content-type': 'application/json' } });
  };
  return { llamadas, fetchImpl };
}

test('sendblue: manda from_number y twilio manda WhatsApp por el sandbox', async () => {
  const config = configurarNotificaciones(ENV);
  assert.deepEqual(config.faltantes.sms, []);
  assert.deepEqual(config.faltantes.whatsapp, []);
  const { llamadas, fetchImpl } = proveedorFalso();
  const sms = await enviar({ canal: 'sms', destino: MIO, mensaje: 'hola' }, { config, fetchImpl });
  assert.equal(sms.estado, 'en_cola');
  assert.deepEqual(JSON.parse(llamadas[0].body), { number: MIO, content: 'hola', from_number: '+16465550100' });
  assert.equal(llamadas[0].url, 'https://api.sendblue.co/api/send-message');
  await enviar({ canal: 'whatsapp', destino: MIO, mensaje: 'hola' }, { config, fetchImpl });
  const form = new URLSearchParams(llamadas[1].body);
  assert.equal(form.get('From'), 'whatsapp:+14155238886');
  assert.equal(form.get('To'), `whatsapp:${MIO}`);
  await assert.rejects(enviar({ canal: 'sms', destino: '+573009999999', mensaje: 'x' }, { config, fetchImpl }), /no está autorizado/);
  assert.deepEqual(configurarNotificaciones({ ...ENV, TWILIO_FROM_WHATSAPP: '' }).faltantes.whatsapp, ['TWILIO_FROM_WHATSAPP']);
});

test('ciclo: analiza, mide, alerta y en prueba avisa solo al número autorizado, sin repetir', async () => {
  const datos = await cargarTodo();
  const db = abrirBitacora(':memory:');
  const { llamadas, fetchImpl } = proveedorFalso();
  const r = await correrCiclo(datos, { env: ENV, fetchImpl, db });
  assert.deepEqual(r.pasos.map((p) => p.id), ['analizar', 'medir', 'alertar', 'avisar']);
  const zonas = r.pasos[2].datos.zonas;
  assert.ok(zonas.length > 0, `la hora de la demo (${fechaDemo(datos)}) debe tener zonas en alerta`);
  assert.ok(llamadas.length > 0);
  for (const l of llamadas) assert.ok(l.body.includes(MIO.slice(1)) || l.body.includes(encodeURIComponent(MIO)), 'solo al número de prueba');
  const avisos = r.pasos[3].datos.avisos;
  assert.ok(avisos.some((a) => a.enviados > 0));
  const antes = llamadas.length;
  const r2 = await correrCiclo(datos, { env: ENV, fetchImpl, db });
  assert.equal(llamadas.length, antes, 'la misma zona y hora no se avisa dos veces');
  assert.ok(r2.pasos[3].datos.avisos.every((a) => ['ya_avisado', 'sin_destinatarios', 'requiere_aprobacion'].includes(a.estado)));
});

test('ciclo: en modo real nunca envía solo', async () => {
  const datos = await cargarTodo();
  const { llamadas, fetchImpl } = proveedorFalso();
  const r = await correrCiclo(datos, { env: { ...ENV, NOTIF_MODO: 'real', NOTIF_REAL_CONFIRMADO: '1' }, fetchImpl, db: abrirBitacora(':memory:') });
  assert.equal(llamadas.length, 0);
  assert.ok(r.pasos[3].datos.avisos.every((a) => a.estado !== 'finalizado'));
});

test('predios: busca por dirección y plan territorial proyecta por zona', async () => {
  const datos = await cargarTodo();
  const id = datos.inmuebles[0].id_inmueble;
  const mapa = new Map([[id, 'Calle 60 # 28-12']]);
  const exacta = buscarPredios(datos, mapa, 'cl 60 no 28 12');
  assert.equal(exacta.coincidencia, 'exacta');
  assert.equal(exacta.predios[0].id_inmueble, id);
  assert.equal(buscarPredios(datos, mapa, 'hola').coincidencia, 'no_entendida');
  const plan = planTerritorial(datos);
  assert.equal(plan.zonas.length, datos.plan.length);
  for (const z of plan.zonas) {
    assert.ok(z.proyeccion.probabilidad_proximo_anio_pct >= 0 && z.proyeccion.probabilidad_proximo_anio_pct <= 100);
    assert.ok(z.acciones.some((a) => a.proceso === 'Conocimiento del riesgo'));
    assert.ok(z.acciones.some((a) => a.proceso === 'Manejo del desastre'));
  }
  assert.ok(plan.temporadas.meses_criticos.includes('octubre') || plan.temporadas.meses_criticos.includes('noviembre'));
});

test('sendblue entrante: exige el secreto y solo contesta al número de prueba', async () => {
  const env = { ...ENV, SENDBLUE_WEBHOOK_SECRET: 'secreto-webhook' };
  const db = abrirBitacora(':memory:');
  const { llamadas, fetchImpl } = proveedorFalso();
  const { Readable } = await import('node:stream');
  const ctx = (cuerpo, secreto) => {
    const req = Readable.from([JSON.stringify(cuerpo)]);
    req.headers = secreto ? { 'sb-signing-secret': secreto } : {};
    return { req, res: { setHeader() {} } };
  };
  const agente = async ({ texto }) => `Respuesta a: ${texto}`;
  const op = { env, fetchImpl, obtenerBitacora: () => db, agente };
  await assert.rejects(recibirSendblue(ctx({}, 'otro'), op), /inválido/);
  await assert.rejects(recibirSendblue(ctx({}, null), { ...op, env: ENV }), /apagado/);
  const ajeno = await recibirSendblue(ctx({ from_number: '+573009999999', content: 'hola', message_handle: 'h1' }, 'secreto-webhook'), op);
  assert.equal(ajeno.respondido, false);
  const mio = await recibirSendblue(ctx({ from_number: MIO, content: '¿Qué hago si llueve?', message_handle: 'h2' }, 'secreto-webhook'), op);
  assert.equal(mio.respondido, true);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(llamadas.length, 1);
  assert.match(JSON.parse(llamadas[0].body).content, /^Respuesta a: ¿Qué hago si llueve\?/);
  const repetido = await recibirSendblue(ctx({ from_number: MIO, content: 'x', message_handle: 'h2' }, 'secreto-webhook'), op);
  assert.equal(repetido.respondido, false);
});

test('lista blanca por canal: cada canal va solo a su número', async () => {
  const env = { ...ENV, NOTIF_NUMEROS_PRUEBA: '', NOTIF_NUMEROS_PRUEBA_SMS: '+573001110001', NOTIF_NUMEROS_PRUEBA_WHATSAPP: '+573001110002' };
  const config = configurarNotificaciones(env);
  assert.deepEqual(config.faltantes.sms, []);
  const { fetchImpl } = proveedorFalso();
  await enviar({ canal: 'whatsapp', destino: '+573001110002', mensaje: 'x' }, { config, fetchImpl });
  await assert.rejects(enviar({ canal: 'sms', destino: '+573001110002', mensaje: 'x' }, { config, fetchImpl }), /no está autorizado/);
  const datos = await cargarTodo();
  const r = await correrCiclo(datos, { env, fetchImpl, db: abrirBitacora(':memory:') });
  for (const a of r.pasos[3].datos.avisos) {
    for (const x of a.resultados ?? []) {
      if (x.canal === 'sms') assert.match(x.telefono, /01$/);
      if (x.canal === 'whatsapp') assert.match(x.telefono, /02$/);
    }
  }
});

test('llamada de alerta por Twilio: lee el aviso con la voz local, sin IA en la nube', async () => {
  const { llamarTwilio } = await import('../server/notificaciones/proveedores/twilio.js');
  let cuerpo;
  const fetchImpl = async (url, o) => { cuerpo = { url: String(url), body: new URLSearchParams(String(o.body)) }; return new Response(JSON.stringify({ sid: 'CA' + 'a'.repeat(32), status: 'queued' }), { status: 201 }); };
  const config = { sid: 'AC' + 'b'.repeat(32), token: 't', remitenteLlamada: '+15550001111', vozUrl: 'https://alertme.ejemplo' };
  const r = await llamarTwilio({ destino: '+573001110001', mensaje: 'PRUEBA. Lluvia fuerte' }, config, fetchImpl, { estadoHablar: () => ({ disponible: true }) });
  assert.equal(r.estado, 'en_cola');
  assert.match(cuerpo.url, /\/Calls\.json$/);
  assert.match(cuerpo.body.get('Twiml'), /<Play>https:\/\/alertme\.ejemplo\/api\/canales\/voz\/audio\/[0-9a-f-]+<\/Play>/);
  assert.doesNotMatch(cuerpo.body.get('Twiml'), /<Say|<Gather|input="speech"/);
  await assert.rejects(llamarTwilio({ destino: '+573001110001', mensaje: 'x' }, config, fetchImpl, { estadoHablar: () => ({ disponible: false, motivo: 'sin modelo' }) }), /voz local/);
});

test('WhatsApp por la línea oficial de Meta: texto libre o plantilla', async () => {
  const { enviarMeta } = await import('../server/notificaciones/proveedores/meta.js');
  let pedido;
  const fetchImpl = async (url, o) => { pedido = { url: String(url), body: JSON.parse(o.body), auth: o.headers.Authorization }; return new Response(JSON.stringify({ messages: [{ id: 'wamid.HBgM=' }] }), { status: 200 }); };
  const config = { telefono: '123456789012345', token: 'tok', version: 'v27.0' };
  const r = await enviarMeta({ destino: '+573001110002', mensaje: 'PRUEBA. Lluvia' }, config, fetchImpl);
  assert.equal(r.id, 'wamid.HBgM=');
  assert.equal(pedido.url, 'https://graph.facebook.com/v27.0/123456789012345/messages');
  assert.deepEqual(pedido.body.text, { preview_url: false, body: 'PRUEBA. Lluvia' });
  assert.equal(pedido.body.to, '573001110002');
  await enviarMeta({ destino: '+573001110002', mensaje: 'x', plantilla: 'alerta_lluvia:es' }, config, fetchImpl);
  assert.equal(pedido.body.template.name, 'alerta_lluvia');
  const c = configurarNotificaciones({ NOTIF_MODO: 'prueba', NOTIF_NUMEROS_PRUEBA: '+573001110002', NOTIF_PROVEEDOR_WHATSAPP: 'meta' });
  assert.deepEqual(c.faltantes.whatsapp, ['META_WHATSAPP_PHONE_ID', 'META_WHATSAPP_TOKEN']);
});

test('chat: con una alerta previa, «¿sí?» va a la IA con la conversación, no al menú', async () => {
  const { responderCiudadano } = await import('../server/canales/agente-ciudadano.js');
  let visto;
  const preguntar = async (_d, texto, canal, _ms, turnos) => { visto = { texto, canal, turnos }; return { texto: 'Sí: en su zona hay alerta. Aléjese del arroyo.', origen: 'qvac_local' }; };
  const datos = await cargarTodo();
  const turnos = [{ rol: 'alerta', texto: 'Alerta de lluvia en Las Garzas', t: Date.now() }];
  const r = await responderCiudadano(datos, { texto: 'Si?', canal: 'chat', turnos }, { preguntar });
  assert.equal(r.intencion, 'conversacion');
  assert.equal(visto.turnos.length, 1);
  // Con un dato de las reglas (qué hacer), la IA lo recibe como apoyo y lo dice con sus palabras.
  await responderCiudadano(datos, { texto: 'que hago si se crece el arroyo', canal: 'chat' }, { preguntar: async (...a) => { visto.apoyo = a[5]; return { texto: 'ok', origen: 'qvac_local' }; } });
  assert.match(visto.apoyo, /inundaci/i);
  // Emergencia: sin IA, inmediata.
  const e = await responderCiudadano(datos, { texto: 'auxilio estamos atrapados', canal: 'chat' }, { preguntar: async () => { throw new Error('no debe llamar a la IA'); } });
  assert.equal(e.intencion, 'emergencia');
  assert.match(r.texto, /Aléjese/); // el chat conserva las tildes
  const menu = await responderCiudadano(datos, { texto: 'hola', canal: 'chat' }, { preguntar: async () => null });
  assert.equal(menu.intencion, 'menu');
});

test('«qué hago si el arroyo se crece frente a mi casa» da qué hacer', async () => {
  const { responderCiudadano } = await import('../server/canales/agente-ciudadano.js');
  const r = await responderCiudadano(await cargarTodo(), { texto: 'que hago si el arroyo se crece frente a mi casa', canal: 'chat' }, { ia: false });
  assert.match(r.intencion, /^consejos_inundacion/);
});

test('WhatsApp entrante por Meta: verificación, firma y respuesta solo al número de prueba', async () => {
  const { createHmac } = await import('node:crypto');
  const { verificarMeta, recibirMeta } = await import('../server/notificaciones/meta-entrante.js');
  const { Readable } = await import('node:stream');
  const CLAVE = 'c'.repeat(32);
  const env = { ...ENV, NOTIF_NUMEROS_PRUEBA_WHATSAPP: '+573001110002', NOTIF_PROVEEDOR_WHATSAPP: 'meta', META_WHATSAPP_PHONE_ID: '123456789012345', META_WHATSAPP_TOKEN: 'tok', META_WEBHOOK_VERIFY_TOKEN: CLAVE, META_APP_SECRET: 's3cr3t' };
  let salida = '';
  const res = { writeHead() {}, end(x) { salida = x; } };
  verificarMeta({ params: { clave: CLAVE }, req: { url: `/x?hub.mode=subscribe&hub.verify_token=${CLAVE}&hub.challenge=12345` }, res }, { env });
  assert.equal(salida, '12345');
  assert.throws(() => verificarMeta({ params: { clave: 'otra' }, req: { url: '/x' }, res }, { env }), /No encontrado/);
  const cuerpo = (de, id) => JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: de, id, type: 'text', text: { body: 'hola' } }] } }] }] });
  const ctx = (b, firma) => { const req = Readable.from([Buffer.from(b)]); req.headers = { 'x-hub-signature-256': firma }; return { params: { clave: CLAVE }, req }; };
  const firmar = (b) => `sha256=${createHmac('sha256', 's3cr3t').update(b).digest('hex')}`;
  const enviados = [];
  const fetchImpl = async (url, o) => { enviados.push(JSON.parse(o.body)); return new Response(JSON.stringify({ messages: [{ id: 'wamid.X' }] }), { status: 200 }); };
  const bitacora = { recibir() {} };
  const agente = async ({ conversar }) => (conversar ? '¡Hola! Soy AlertMe.' : 'menú');
  await assert.rejects(recibirMeta(ctx(cuerpo('573001110002', 'a'), 'sha256=mala'), { env, fetchImpl, obtenerBitacora: () => bitacora, agente }), /Firma/);
  const b1 = cuerpo('573001110002', 'b');
  assert.equal((await recibirMeta(ctx(b1, firmar(b1)), { env, fetchImpl, obtenerBitacora: () => bitacora, agente })).respondidos, 1);
  const b2 = cuerpo('573009999999', 'c');
  assert.equal((await recibirMeta(ctx(b2, firmar(b2)), { env, fetchImpl, obtenerBitacora: () => bitacora, agente })).respondidos, 0);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].to, '573001110002');
  assert.equal(enviados[0].text.body, '¡Hola! Soy AlertMe.');
});

test('Telegram: contesta como agente solo a los chats de prueba y manda la alerta del ciclo', async () => {
  const { atenderTelegram, configuracionTelegram, alertaTelegram } = await import('../server/canales/telegram.js');
  const env = { ...ENV, TELEGRAM_BOT_TOKEN: '123456789:' + 'A'.repeat(35), TELEGRAM_CHATS_PRUEBA: '111' };
  const c = configuracionTelegram(env);
  assert.ok(c.activo);
  const llamadas = [];
  const fetchImpl = async (url, o) => { llamadas.push({ metodo: String(url).split('/').pop(), body: JSON.parse(o.body) }); return new Response(JSON.stringify({ ok: true, result: {} })); };
  const agente = async ({ conversar, canal }) => (conversar && canal === 'telegram' ? '¡Hola! Soy AlertMe.' : 'x');
  const r = await atenderTelegram({ message: { chat: { id: 111, type: 'private' }, text: '/start' } }, { c, agente, fetchImpl });
  assert.equal(r, '¡Hola! Soy AlertMe.');
  assert.equal(await atenderTelegram({ message: { chat: { id: 222, type: 'private' }, text: 'hola' } }, { c, agente, fetchImpl }), null);
  const envios = llamadas.filter((x) => x.metodo === 'sendMessage');
  assert.deepEqual(envios.map((x) => x.body.chat_id), [111]);
  assert.equal(await alertaTelegram('PRUEBA. Lluvia', { env, fetchImpl }), 1);
  assert.equal(await alertaTelegram('x', { env: { ...env, NOTIF_MODO: 'real' }, fetchImpl }), 0);
});

test('Push: guarda suscripciones válidas, en prueba solo envía a funcionarios y borra las vencidas', async () => {
  const { abrirBitacora } = await import('../server/notificaciones/almacen.js');
  const { enviarPush, llavesVapid, suscripcionValida } = await import('../server/notificaciones/push.js');
  const db = abrirBitacora(':memory:');
  const llaves = llavesVapid(db, {});
  assert.deepEqual(llavesVapid(db, {}), llaves);
  const sus = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/abc${n}defghij`, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });
  assert.ok(suscripcionValida(sus(1)));
  assert.ok(!suscripcionValida({ endpoint: 'http://x/y', keys: {} }));
  db.suscribirPush({ endpoint: sus(1).endpoint, claves: sus(1).keys, ambito: 'funcionario' });
  db.suscribirPush({ endpoint: sus(2).endpoint, claves: sus(2).keys, ambito: 'ciudadano', barrio: 'Rebolo' });
  db.suscribirPush({ endpoint: sus(3).endpoint, claves: sus(3).keys, ambito: 'funcionario' });
  const vistos = [];
  const enviar = async (s) => { vistos.push(s.endpoint); if (s.endpoint.includes('abc3')) throw Object.assign(new Error('gone'), { statusCode: 410 }); };
  const r = await enviarPush(db, { titulo: 't', cuerpo: 'c' }, { env: { ...ENV, NOTIF_MODO: 'prueba' }, enviar });
  assert.deepEqual(r, { enviados: 1, fallidos: 1 });
  assert.ok(!vistos.some((e) => e.includes('abc2')));
  assert.equal(db.suscripcionesPush().length, 2);
  db.cerrar();
});

test('Correo (Resend): solo a la lista blanca, plantilla HTML escapada y marcado de prueba', async () => {
  const { alertaCorreo, configuracionCorreo, plantillaAlerta } = await import('../server/canales/correo.js');
  const env = { ...ENV, NOTIF_MODO: 'prueba', RESEND_API_KEY: 're_' + 'x'.repeat(20), NOTIF_CORREOS_PRUEBA: 'yo@ejemplo.co, no-es-correo' };
  assert.deepEqual(configuracionCorreo(env).destinos, ['yo@ejemplo.co']);
  assert.ok(!configuracionCorreo({ ...env, RESEND_API_KEY: '' }).activo);
  const vistos = [];
  const fetchImpl = async (url, o) => { vistos.push({ url, body: JSON.parse(o.body), auth: o.headers.Authorization }); return new Response('{"id":"e1"}'); };
  assert.equal(await alertaCorreo({ titulo: 'Alerta <b>', texto: 'Lluvia *fuerte*', nivel: 'alto', zona: 'Rebolo' }, { env, fetchImpl }), 1);
  assert.equal(vistos[0].url, 'https://api.resend.com/emails');
  assert.deepEqual(vistos[0].body.to, 'yo@ejemplo.co');
  assert.match(vistos[0].body.subject, /^\[PRUEBA\] /);
  assert.ok(vistos[0].body.html.includes('Alerta &lt;b&gt;') && !vistos[0].body.html.includes('<b>'));
  assert.ok(plantillaAlerta({ titulo: 't', texto: 'x', prueba: false }).includes('tel:123'));
  assert.equal(await alertaCorreo({ titulo: 't', texto: 'x' }, { env: { ...env, NOTIF_CORREOS_PRUEBA: '' }, fetchImpl }), 0);
});
