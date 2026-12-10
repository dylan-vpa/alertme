// Flujos de análisis del agente (server/agente): validación estricta, permisos (solo Prevención),
// aprobación humana obligatoria en el aviso a hogares, vista previa que no envía nada, ejecución real con
// bandeja de aprobación (clima y mensajería con conectores de prueba que registran cada llamada), versiones,
// ajustes que lee el chat y CSRF con una sesión real.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-agente-'));
const ARCHIVO = path.join(DIR, 'flujos.json');
process.env.AGENTE_ARCHIVO = ARCHIVO;
process.env.IA = 'off';
process.env.AGENTE_MOTOR = 'off';

const ag = await import('../server/agente/flujos.js');
const motor = await import('../server/agente/motor.js');
const { fijarConectores } = await import('../server/agente/conectores.js');

// Conectores de prueba: lluvia por zona con la forma de Open-Meteo y una mensajería que anota cada envío.
const LLUVIA = { 'ZI-06': { actual: 30, max24: 47 }, 'ZI-07': { actual: 2, max24: 12 } };
let climaOk = true;
const enviados = [];
let faltantes = { whatsapp: ['NOTIF_WHATSAPP_PLANTILLA'], sms: [], llamada: ['ZOMMIA_AGENTE_AVISO_ID'] };
const conectoresPrueba = {
  clima: async (d) => (climaOk ? {
    ok: true, fuente: 'open-meteo', actualizado_en: '2026-12-09T15:00:00Z', desactualizado: false,
    zonas: d.plan.map((z) => ({ id_zona: z.id_zona, actual: { lluvia_mm_h: LLUVIA[z.id_zona]?.actual ?? 0 }, max_6h_mm_h: 0, max_24h_mm_h: LLUVIA[z.id_zona]?.max24 ?? 0, probabilidad_max_pct: 80, hora_pico: null })),
  } : { ok: false, problema: 'Sin conexión al servicio de clima (Open-Meteo). Revise la conexión a internet del servidor.' }),
  mensajeria: async () => ({
    configurar: () => ({ modo: 'prueba', confirmado: false, faltantes, proveedores: { whatsapp: 'zommia', sms: 'twilio', llamada: 'zommia' } }),
    enviar: async (m) => { enviados.push(m); return { id: `SM${enviados.length}`, estado: 'aceptado' }; },
  }),
};
let datos, server, url;
const servidores = [];

before(async () => {
  const { cargarTodo } = await import('../server/datos/index.js');
  const { crearRutas } = await import('../server/api/rutas.js');
  const { rolDe } = await import('../server/api/privacidad.js');
  datos = await cargarTodo();
  fijarConectores(conectoresPrueba);
  const manejar = crearRutas(datos);
  server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    try { await manejar(req, res, u, rolDe(req)); } catch (e) { if (!res.headersSent) { res.writeHead(e.status || 500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); } else res.end(); }
  });
  await new Promise((ok) => server.listen(0, ok));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server?.close();
  await Promise.all(servidores.map((p) => new Promise((ok) => { p.once('exit', ok); p.kill(); })));
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch {}
});

const pedir = async (ruta, { rol = 'funcionario', method = 'GET', body } = {}) => {
  const r = await fetch(url + ruta, { method, headers: { 'X-Rol': rol, 'X-Usuario': 'prueba', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const flujo = async (id) => (await pedir(`/api/agente/flujos/${id}`)).json;

// ------------------------------------------------------------------ semillas y validación
test('agente: las 4 semillas existen y pasan su propia validación', async () => {
  const { json } = await pedir('/api/agente/flujos');
  assert.deepEqual(json.flujos.map((f) => f.id).sort(), ['alerta-lluvia', 'aviso-hogares', 'explicacion-vivienda', 'priorizacion-visitas']);
  for (const f of json.flujos) {
    const completo = await flujo(f.id);
    assert.doesNotThrow(() => ag.validarFlujo(completo, completo, datos), f.id);
  }
  assert.equal(json.flujos.find((f) => f.id === 'aviso-hogares').aprobacion_humana, true);
  assert.equal(json.catalogo.canales.sms.max, 306, 'el límite del SMS sale de notificaciones/canales.js');
});

test('agente: validación estricta con errores claros', async () => {
  const f = await flujo('alerta-lluvia');
  const mal = (cambio, re) => assert.throws(() => ag.validarFlujo({ ...f, ...cambio }, f, datos), (e) => re.test(e.message), JSON.stringify(cambio));
  mal({ disparador: { tipo: 'rayo' } }, /disparador/);
  mal({ disparador: { tipo: 'horario', hora: '25:00' } }, /HH:MM/);
  mal({ condiciones: { ...f.condiciones, umbral: { modo: 'global', global_mm_h: -3 } } }, /umbral global/);
  mal({ condiciones: { ...f.condiciones, umbral: { modo: 'por_zona', por_zona: { 'ZX-99': 20 } } } }, /ZX-99 no existe/);
  mal({ condiciones: { ...f.condiciones, umbral: { modo: 'ninguno' } } }, /necesita un umbral/);
  mal({ condiciones: { ...f.condiciones, probabilidad_min_pct: 140 } }, /probabilidad/);
  mal({ condiciones: { ...f.condiciones, niveles: [] } }, /niveles de riesgo/);
  mal({ condiciones: { ...f.condiciones, amenazas: ['volcan'] } }, /volcan/);
  mal({ pasos: [...f.pasos].reverse() }, /fuera de orden/);
  mal({ plantillas: { app_interna: 'Hola {nombre_familia}' } }, /\{nombre_familia\}/);
  mal({ canales: ['fax'] }, /fax/);
  mal({ destinatarios: { internos: [], hogares: { solo_con_consentimiento: true } } }, /interno/);
  mal({ id: 'otro' }, /identificador/);
  mal({ clave_rara: 1 }, /no reconocidos/);
  // La API responde 400 con la lista de errores.
  const r = await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { condiciones: { ...f.condiciones, niveles: [] }, disparador: { tipo: 'rayo' } } });
  assert.equal(r.status, 400);
  assert.ok(r.json.errores.length >= 2, 'devuelve todos los errores, no solo el primero');
});

test('agente: un SMS que pasaría del límite con los datos de alguna zona no se guarda', async () => {
  const f = await flujo('aviso-hogares');
  const largo = `${f.plantillas.sms} ${'Atienda las indicaciones del comité barrial. '.repeat(3)}`;
  const r = await pedir('/api/agente/flujos/aviso-hogares', { method: 'PUT', body: { plantillas: { ...f.plantillas, sms: largo } } });
  assert.equal(r.status, 400);
  assert.match(r.json.error, /SMS pasa del límite de 306 caracteres/);
});

// ------------------------------------------------------------------ permisos
test('agente: Campo y Ciudadanía reciben 403 en todo', async () => {
  const f = await flujo('alerta-lluvia');
  for (const rol of ['campo', 'publico']) {
    for (const [ruta, method, body] of [
      ['/api/agente/flujos', 'GET'], ['/api/agente/flujos/alerta-lluvia', 'GET'], ['/api/agente/flujos/alerta-lluvia/historial', 'GET'],
      ['/api/agente/flujos/alerta-lluvia', 'PUT', { ...f, activo: false }], ['/api/agente/flujos/alerta-lluvia/vista-previa', 'POST', {}],
      ['/api/agente/flujos/aviso-hogares/ejecutar', 'POST', {}], ['/api/agente/ejecuciones', 'GET'], ['/api/agente/ejecuciones/x/aprobar', 'POST', {}],
      ['/api/agente/ejecuciones/x/cancelar', 'POST', {}], ['/api/agente/conexiones', 'GET'],
      ['/api/agente/flujos/alerta-lluvia/restaurar', 'POST', { version: 1 }], ['/api/agente/ajustes', 'GET'], ['/api/agente/ajustes', 'PUT', { tono: 'cercano' }],
      ['/api/agente/bitacora', 'GET'],
    ]) {
      const r = await pedir(ruta, { rol, method, body });
      assert.equal(r.status, 403, `${rol} ${method} ${ruta}`);
      assert.match(r.json.error, /equipo de Prevención/);
    }
  }
  assert.equal((await flujo('alerta-lluvia')).activo, true, 'nada cambió');
});

// ------------------------------------------------------------------ aprobación humana
test('agente: no se puede quitar ni apagar la aprobación humana del aviso a hogares', async () => {
  const f = await flujo('aviso-hogares');
  const sin = await pedir('/api/agente/flujos/aviso-hogares', { method: 'PUT', body: { pasos: f.pasos.filter((p) => p.tipo !== 'aprobacion') } });
  assert.equal(sin.status, 400);
  assert.match(sin.json.error, /aprobación humana es obligatoria/);
  const apagada = await pedir('/api/agente/flujos/aviso-hogares', { method: 'PUT', body: { pasos: f.pasos.map((p) => (p.tipo === 'aprobacion' ? { ...p, activo: false } : p)) } });
  assert.equal(apagada.status, 400);
  // Ni probando un borrador ni restaurando una versión se salta la regla.
  const probar = await pedir('/api/agente/flujos/aviso-hogares/vista-previa', { method: 'POST', body: { flujo: { ...f, pasos: f.pasos.filter((p) => p.tipo !== 'aprobacion') } } });
  assert.equal(probar.status, 400);
  // Tampoco a hogares sin consentimiento ni por el canal interno.
  const sinConsent = await pedir('/api/agente/flujos/aviso-hogares', { method: 'PUT', body: { destinatarios: { internos: [], hogares: { solo_con_consentimiento: false } } } });
  assert.match(sinConsent.json.error, /Ley 1581/);
  const enApp = await pedir('/api/agente/flujos/aviso-hogares', { method: 'PUT', body: { canales: ['app_interna'], plantillas: { app_interna: 'x' } } });
  assert.match(enApp.json.error, /solo para el equipo/);
  assert.equal((await flujo('aviso-hogares')).version, f.version, 'no se guardó ninguna versión');
});

// ------------------------------------------------------------------ vista previa (clima real por conector, no envía)
test('agente: la vista previa usa el clima del conector, dice qué falta configurar y no envía ni guarda', async () => {
  const existia = fs.existsSync(ARCHIVO);
  const mtime = existia ? fs.statSync(ARCHIVO).mtimeMs : null;
  const v = (await flujo('aviso-hogares')).version;
  const r = await pedir('/api/agente/flujos/aviso-hogares/vista-previa', { method: 'POST', body: {} });
  assert.equal(r.status, 200);
  const p = r.json;
  assert.equal(p.vista_previa, true);
  assert.equal(p.enviado, false);
  assert.equal(p.requiere_aprobacion, true);
  assert.deepEqual(p.zonas.filter((z) => z.dispara).map((z) => z.id_zona), ['ZI-06'], 'solo la zona con lluvia sobre su umbral (30 ≥ 25 mm/h)');
  assert.equal(p.zonas.find((z) => z.id_zona === 'ZI-06').lluvia_mm_h, 30);
  assert.equal(p.zonas.find((z) => z.id_zona === 'ZI-07').dispara, false, '2 mm/h no llega a 40');
  assert.equal(p.escenario.clima.fuente, 'open-meteo');
  assert.equal(p.listo, false);
  assert.ok(p.problemas.some((x) => /Falta configurar ZommIA para WhatsApp: NOTIF_WHATSAPP_PLANTILLA/.test(x)), p.problemas.join(' | '));
  assert.ok(p.problemas.some((x) => /teléfonos verificados/.test(x)), 'sin teléfonos reales no finge destinatarios');
  assert.equal(p.canales.sms.listo, true);
  assert.equal(p.hogares.recibirian, 0);
  assert.ok(p.hogares.con_consentimiento > 0 && p.hogares.en_zonas === p.hogares.con_consentimiento + p.hogares.sin_consentimiento);
  assert.deepEqual(p.mensajes.map((m) => m.canal), ['whatsapp', 'sms', 'llamada']);
  const sms = p.mensajes.find((m) => m.canal === 'sms');
  assert.doesNotMatch(sms.texto, /[áéíóú]/, 'el SMS va sin tildes');
  assert.ok(sms.caracteres <= 306 && sms.segmentos >= 1);
  assert.match(p.mensajes.find((m) => m.canal === 'llamada').texto, /^Mensaje de la Alcaldía\..*uno, dos, tres/);
  assert.doesNotMatch(JSON.stringify(p), /demo|simulad/i, 'no habla de datos simulados');
  assert.equal(enviados.length, 0, 'la vista previa no llama a la mensajería');
  assert.equal((await flujo('aviso-hogares')).version, v, 'no crea versiones');
  assert.equal(fs.existsSync(path.join(DIR, 'ejecuciones.json')), false, 'no crea ejecuciones');
  assert.equal(fs.existsSync(ARCHIVO), existia);
  if (existia) assert.equal(fs.statSync(ARCHIVO).mtimeMs, mtime, 'no escribe en disco');
});

test('agente: sin servicio de clima no se inventa lluvia: ninguna zona y el problema a la vista', async () => {
  climaOk = false;
  try {
    const r = await pedir('/api/agente/flujos/alerta-lluvia/vista-previa', { method: 'POST', body: {} });
    assert.equal(r.status, 200);
    assert.equal(r.json.zonas_disparadas, 0);
    assert.ok(r.json.zonas.every((z) => z.lluvia_mm_h === null));
    assert.equal(r.json.mensajes.length, 0);
    assert.match(r.json.problemas[0], /Sin conexión al servicio de clima/);
    assert.equal(r.json.escenario.clima, null);
    const ej = await pedir('/api/agente/flujos/alerta-lluvia/ejecutar', { method: 'POST', body: {} });
    assert.equal(ej.status, 200);
    assert.equal(ej.json.creada, false);
    assert.match(ej.json.motivo, /Sin conexión/);
    const c = (await pedir('/api/agente/conexiones')).json;
    assert.equal(c.clima.listo, false);
    assert.equal(c.canales.app_interna.listo, true);
    assert.equal(c.canales.whatsapp.listo, false);
  } finally { climaOk = true; }
  // Un flujo que no depende de la lluvia sigue funcionando con los datos del territorio.
  const pr = await pedir('/api/agente/flujos/priorizacion-visitas/vista-previa', { method: 'POST', body: {} });
  assert.equal(pr.status, 200);
  assert.equal(pr.json.escenario.clima, null);
  assert.ok(pr.json.prioridad.length > 0);
});

test('agente: un borrador con umbral global alto no dispara ninguna zona', async () => {
  const f = await flujo('alerta-lluvia');
  const r = await pedir('/api/agente/flujos/alerta-lluvia/vista-previa', { method: 'POST', body: { flujo: { ...f, condiciones: { ...f.condiciones, umbral: { modo: 'global', global_mm_h: 290 } } } } });
  assert.equal(r.status, 200);
  assert.equal(r.json.zonas_disparadas, 0);
  assert.equal(r.json.mensajes.length, 0);
});

// ------------------------------------------------------------------ ejecución real, bandeja y aprobación
test('agente: el aviso a hogares queda en la bandeja; aprobar exige sesión y envía con tope y sin guardar teléfonos', async () => {
  const ej = await pedir('/api/agente/flujos/aviso-hogares/ejecutar', { method: 'POST', body: {} });
  assert.equal(ej.status, 201);
  const e = ej.json.ejecucion;
  assert.equal(e.estado, 'esperando_aprobacion');
  assert.deepEqual(e.zonas, ['ZI-06']);
  assert.equal(enviados.length, 0, 'nada sale sin aprobación');
  const bandeja = (await pedir('/api/agente/ejecuciones')).json.ejecuciones;
  assert.equal(bandeja[0].id, e.id);

  // Con la cabecera del modo de pruebas no se aprueba: hace falta una persona con sesión.
  const sinSesion = await pedir(`/api/agente/ejecuciones/${e.id}/aprobar`, { method: 'POST', body: {} });
  assert.equal(sinSesion.status, 403);
  assert.match(sinSesion.json.error, /inicie sesión/);

  // Mensajería configurada y teléfonos verificados (de prueba) para los hogares.
  const antes = { faltantes, tope: process.env.AGENTE_TOPE_ENVIO };
  faltantes = { whatsapp: [], sms: [], llamada: [] };
  process.env.AGENTE_TOPE_ENVIO = '3';
  datos.telefonosNotificacion = new Map(datos.hogares.map((h, i) => [h.id_hogar, `+57300${String(i).padStart(7, '0')}`]));
  try {
    const a = await motor.aprobarEjecucion(e.id, datos, { usuario: 'ana', rol: 'funcionario' });
    assert.equal(a.estado, 'finalizada');
    assert.equal(a.aprobado_por, 'ana');
    assert.equal(enviados.length, 3, 'respeta el tope de envíos por aprobación');
    assert.equal(a.resumen.enviado, 3);
    assert.equal(a.resumen.no_enviado, e.destinatarios - 3);
    assert.ok(a.resultados.filter((x) => x.estado === 'no_enviado').every((x) => /tope de 3/.test(x.motivo)));
    for (const m of enviados) {
      assert.match(m.destino, /^\+57300\d{7}$/);
      assert.ok(['whatsapp', 'sms', 'llamada'].includes(m.canal));
      if (m.canal === 'sms') assert.doesNotMatch(m.mensaje, /[áéíóú]/);
      else assert.match(m.mensaje, /Puerto Nuevo/);
    }
    const otra = await pedir(`/api/agente/ejecuciones/${e.id}/aprobar`, { method: 'POST', body: {} });
    assert.equal(otra.status, 403);
    await assert.rejects(motor.aprobarEjecucion(e.id, datos, { usuario: 'ana' }), /ya está finalizada/);
    assert.doesNotMatch(fs.readFileSync(path.join(DIR, 'ejecuciones.json'), 'utf8'), /\+57300/, 'los teléfonos no se guardan');
  } finally {
    faltantes = antes.faltantes;
    if (antes.tope === undefined) delete process.env.AGENTE_TOPE_ENVIO; else process.env.AGENTE_TOPE_ENVIO = antes.tope;
    delete datos.telefonosNotificacion;
    enviados.length = 0;
  }
});

test('agente: sin teléfonos o con un canal sin configurar, el aprobado queda «no enviado» con el motivo', async () => {
  const { ejecucion } = await motor.ejecutarFlujo('aviso-hogares', datos, { origen: 'manual', quien: { usuario: 'prueba' } });
  const a = await motor.aprobarEjecucion(ejecucion.id, datos, { usuario: 'ana' });
  assert.equal(enviados.length, 0);
  assert.equal(a.resumen.no_enviado, a.resultados.length);
  assert.ok(a.resultados.filter((x) => x.canal === 'whatsapp').every((x) => /Falta configurar ZommIA/.test(x.motivo)));
  assert.ok(a.resultados.filter((x) => x.canal === 'sms').every((x) => /teléfonos verificados/.test(x.motivo)));
});

test('agente: un flujo interno sin aprobación publica en la app al ejecutarse', async () => {
  const r = await pedir('/api/agente/flujos/alerta-lluvia/ejecutar', { method: 'POST', body: {} });
  assert.equal(r.status, 201);
  const e = r.json.ejecucion;
  assert.equal(e.estado, 'finalizada');
  assert.ok(e.resultados.length > 0 && e.resultados.every((x) => x.estado === 'publicado' && x.canal === 'app_interna'));
  assert.equal(enviados.length, 0);
  const off = await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { activo: false } });
  assert.equal(off.status, 200);
  assert.equal((await pedir('/api/agente/flujos/alerta-lluvia/ejecutar', { method: 'POST', body: {} })).json.motivo, 'El flujo está apagado.');
  await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { activo: true } });
});

test('agente: la revisión automática no repite el mismo aviso; descartar, vencer y cambiar el flujo bloquean el envío', async () => {
  const pendientes = (await motor.listarEjecuciones()).filter((e) => e.estado === 'esperando_aprobacion');
  for (const p of pendientes) await pedir(`/api/agente/ejecuciones/${p.id}/cancelar`, { method: 'POST', body: {} });
  const t = Date.now();
  const r1 = await motor.revisarAhora(datos, t);
  assert.deepEqual(r1.filter((x) => x.creada).map((x) => x.id).sort(), ['alerta-lluvia', 'aviso-hogares'], 'solo los flujos por lluvia; los manuales no corren solos');
  const r2 = await motor.revisarAhora(datos, t + 60_000);
  assert.ok(r2.every((x) => !x.creada), 'mismas zonas: no se repite');
  const pend = r1.find((x) => x.id === 'aviso-hogares').ejecucion;
  const c = await pedir(`/api/agente/ejecuciones/${pend}/cancelar`, { method: 'POST', body: {} });
  assert.equal(c.json.estado, 'cancelada');
  await assert.rejects(motor.aprobarEjecucion(pend, datos, { usuario: 'ana' }), /ya está cancelada/);

  const vieja = await motor.ejecutarFlujo('aviso-hogares', datos, { origen: 'manual', ahora: Date.now() - 3 * 60 * 60_000 });
  assert.equal((await motor.listarEjecuciones()).find((e) => e.id === vieja.ejecucion.id).estado, 'vencida');
  await assert.rejects(motor.aprobarEjecucion(vieja.ejecucion.id, datos, { usuario: 'ana' }), /venció/);

  const nueva = await motor.ejecutarFlujo('aviso-hogares', datos, { origen: 'manual' });
  const f = await flujo('aviso-hogares');
  const g = await pedir('/api/agente/flujos/aviso-hogares', { method: 'PUT', body: { plantillas: { ...f.plantillas, whatsapp: `${f.plantillas.whatsapp} Gracias.` } } });
  assert.equal(g.status, 200);
  await assert.rejects(motor.aprobarEjecucion(nueva.ejecucion.id, datos, { usuario: 'ana' }), /El flujo cambió/);
  assert.equal(enviados.length, 0);
  await pedir('/api/agente/flujos/aviso-hogares/restaurar', { method: 'POST', body: { version: f.version } });
});

// ------------------------------------------------------------------ versiones, restaurar, bitácora
test('agente: guardar crea versión con bitácora; restaurar vuelve atrás; 409 si la versión es vieja', async () => {
  const f = await flujo('alerta-lluvia');
  const r = await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { version: f.version, condiciones: { ...f.condiciones, umbral: { modo: 'por_zona', por_zona: { 'ZI-01': 18 } } } } });
  assert.equal(r.status, 200);
  assert.equal(r.json.flujo.version, f.version + 1);
  assert.match(r.json.cambios[0], /Umbral de lluvia: por zona \(los del plan\) → por zona \(ZI-01: 18\)/);
  assert.equal((await ag.umbralesVigentes()).por_zona['ZI-01'], 18, 'el clima leería el umbral nuevo');
  assert.equal((await ag.umbralesVigentes()).por_zona['ZI-07'], 40, 'las demás zonas siguen con el del plan');

  const vieja = await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { version: f.version, activo: false } });
  assert.equal(vieja.status, 409);

  const h = (await pedir('/api/agente/flujos/alerta-lluvia/historial')).json.versiones;
  assert.deepEqual(h.slice(0, 2).map((x) => x.version), [f.version + 1, f.version]);
  assert.equal(h[0].usuario, 'prueba');

  const rest = await pedir('/api/agente/flujos/alerta-lluvia/restaurar', { method: 'POST', body: { version: f.version } });
  assert.equal(rest.status, 200);
  assert.equal(rest.json.flujo.version, f.version + 2);
  assert.match(rest.json.cambios[0], /Restauró la versión/);
  assert.equal((await ag.umbralesVigentes()).por_zona['ZI-01'], 25);

  const b = (await pedir('/api/agente/bitacora?id=alerta-lluvia')).json.bitacora;
  assert.deepEqual(b.slice(0, 2).map((x) => x.accion), ['restaurar', 'editar']);
  assert.ok(fs.existsSync(ARCHIVO), 'se guarda en el archivo del agente');

  const off = await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { activo: false } });
  assert.deepEqual(off.json.cambios, ['Desactivó el flujo']);
  await pedir('/api/agente/flujos/alerta-lluvia', { method: 'PUT', body: { activo: true } });
  assert.equal((await pedir('/api/agente/flujos/no-existe')).status, 404);
});

// ------------------------------------------------------------------ ajustes
test('agente: ajustes del chat con validación y efecto en el prompt', async () => {
  const mal = await pedir('/api/agente/ajustes', { method: 'PUT', body: { tono: 'gracioso', max_viviendas: 0 } });
  assert.equal(mal.status, 400);
  assert.equal(mal.json.errores.length, 2);
  const ok = await pedir('/api/agente/ajustes', { method: 'PUT', body: { tono: 'cercano', citar_fuentes: false, max_viviendas: 5 } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.max_viviendas, 5);
  const a = await ag.ajustesAgente();
  assert.match(ag.instruccionesAjustes(a), /cercano/);
  assert.doesNotMatch(ag.instruccionesAjustes(a), /corchetes/);
  assert.match(ag.instruccionesAjustes({ tono: 'formal', citar_fuentes: true }), /formal.*\[1\]/s);
  await pedir('/api/agente/ajustes', { method: 'PUT', body: { tono: 'formal', citar_fuentes: true, max_viviendas: 10 } });
});

// ------------------------------------------------------------------ CSRF y sesión real
async function puertoLibre() {
  const s = net.createServer();
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address();
  await new Promise((ok) => s.close(ok));
  return port;
}

test('agente: con sesión, guardar exige el token CSRF; Campo con sesión recibe 403', async () => {
  const { abrirAlmacen } = await import('../server/auth/almacen.js');
  const F = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/fixtures/auth-prueba.json'), 'utf8'));
  const DB = path.join(DIR, 'auth.db');
  const a = abrirAlmacen(DB);
  for (const u of [F.prevencion, F.campo]) await a.crear(u);
  a.cerrar();
  const port = await puertoLibre();
  const p = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, APP_HOST: '', PORT: String(port), IA: 'off', AUTH_DB: DB, DEMO: '', AUTH_DEMO: '', ADMIN_USUARIO: '', ADMIN_CLAVE: '', AGENTE_ARCHIVO: path.join(DIR, 'csrf', 'flujos.json'), AGENTE_MOTOR: 'off', CONV_DB: path.join(DIR, 'csrf', 'conv.db'), NOTIF_DB: path.join(DIR, 'csrf', 'bitacora.db'), MONITOREO: 'off' },
  });
  servidores.push(p);
  let log = '';
  p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  const base = `http://localhost:${port}`;
  let listo = false;
  for (let i = 0; i < 100 && !listo; i++) { try { listo = (await fetch(`${base}/api/estado`)).ok; } catch {} if (!listo) await new Promise((r) => setTimeout(r, 150)); }
  assert.ok(listo, log);

  const entrar = async (u) => {
    const r = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ usuario: u.usuario, clave: u.clave }) });
    const cookies = r.headers.getSetCookie().map((c) => c.split(';')[0]);
    return { cookie: cookies.join('; '), csrf: decodeURIComponent(cookies.find((c) => c.startsWith('tp_csrf=')).split('=')[1]) };
  };
  const prev = await entrar(F.prevencion);
  const cuerpo = JSON.stringify({ activo: false });
  const sinToken = await fetch(`${base}/api/agente/flujos/alerta-lluvia`, { method: 'PUT', headers: { Cookie: prev.cookie, 'Content-Type': 'application/json' }, body: cuerpo });
  assert.equal(sinToken.status, 403);
  assert.match((await sinToken.json()).error, /CSRF/);
  const conToken = await fetch(`${base}/api/agente/flujos/alerta-lluvia`, { method: 'PUT', headers: { Cookie: prev.cookie, 'Content-Type': 'application/json', 'X-CSRF': prev.csrf }, body: cuerpo });
  assert.equal(conToken.status, 200);
  const j = await conToken.json();
  assert.equal(j.flujo.actualizado_por, F.prevencion.usuario, 'la bitácora toma el usuario de la sesión');

  const campo = await entrar(F.campo);
  const c = await fetch(`${base}/api/agente/flujos`, { headers: { Cookie: campo.cookie } });
  assert.equal(c.status, 403);

  // Con sesión de Prevención la aprobación pasa el control de sesión (aquí el aviso no existe: 404).
  const ap = await fetch(`${base}/api/agente/ejecuciones/no-existe/aprobar`, { method: 'POST', headers: { Cookie: prev.cookie, 'Content-Type': 'application/json', 'X-CSRF': prev.csrf }, body: '{}' });
  assert.equal(ap.status, 404);
});
