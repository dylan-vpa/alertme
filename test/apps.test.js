// Apps nativas: el servidor que arranca la app de escritorio y la lógica de la app de celular.
// No hay red externa: el servidor escucha en 127.0.0.1 y la app móvil se prueba con fetch simulado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { iniciarServidor } from '../apps/escritorio/servidor.js';
import { alertasBarrio, crearApi, origenServidor } from '../apps/movil/api.js';
import { esIpLan } from '../apps/movil/lan.js';

const RAIZ = path.resolve(import.meta.dirname, '..');

test('escritorio: el servidor local arranca en 127.0.0.1, responde /api/estado y se cierra', { timeout: 60_000 }, async () => {
  const servidor = iniciarServidor({ raiz: RAIZ, env: { IA: 'off', DEMO: '' } });
  try {
    const origen = await servidor.listo;
    assert.match(origen, /^http:\/\/127\.0\.0\.1:\d+$/);
    const estado = await (await fetch(`${origen}/api/estado`)).json();
    assert.ok(Number.isInteger(estado.datos.zonas) && estado.datos.zonas > 0);
    const app = await fetch(`${origen}/app/`);
    assert.ok([200, 404].includes(app.status), 'la ruta /app/ responde (404 si falta web/dist)');
  } finally {
    await servidor.cerrar();
  }
  await servidor.fin;
});

test('móvil: solo acepta HTTPS o una IP privada autorizada', () => {
  assert.equal(origenServidor(' https://alertme.barranquilla.gov.co/ '), 'https://alertme.barranquilla.gov.co');
  assert.equal(origenServidor('http://192.168.1.20:4321', ['192.168.1.20']), 'http://192.168.1.20:4321');
  assert.throws(() => origenServidor('http://192.168.1.20:4321'), /HTTPS/);
  assert.throws(() => origenServidor('http://ejemplo.com', ['ejemplo.com']), /HTTPS/);
  assert.throws(() => origenServidor('https://a.co/ruta'), /solo la dirección/);
  assert.throws(() => origenServidor('no es url'), /dirección completa/);
  assert.ok(esIpLan('10.0.0.5') && esIpLan('172.16.0.1') && !esIpLan('172.32.0.1') && !esIpLan('8.8.8.8'));
});

test('móvil: valida que el servidor sea AlertMe con fetch simulado', async () => {
  const pedidas = [];
  const simulado = (respuesta) => async (url, opciones) => {
    pedidas.push({ url, opciones });
    return { ok: true, json: async () => respuesta };
  };
  await crearApi('https://servidor.test', simulado({ ia: { llm: 'listo' }, datos: { zonas: 9 } })).validar();
  assert.equal(pedidas[0].url, 'https://servidor.test/api/estado');
  assert.equal(pedidas[0].opciones.credentials, 'omit');
  await assert.rejects(crearApi('https://otro.test', simulado({ hola: 1 })).validar(), /no corresponde/);
});

test('móvil: avisa una sola vez por cada zona que entra en alerta', () => {
  const resumen = (alerta) => ({ zonas: [
    { id_zona: 'ZI-01', lluvia: { en_alerta: alerta } },
    { id_zona: 'ZD-01', lluvia: { en_alerta: false } },
  ] });
  const primera = alertasBarrio(resumen(true), []);
  assert.equal(primera.nueva.id_zona, 'ZI-01');
  assert.deepEqual(primera.actuales, ['ZI-01']);
  assert.equal(alertasBarrio(resumen(true), primera.actuales).nueva, undefined);
  const calma = alertasBarrio(resumen(false), primera.actuales);
  assert.deepEqual(calma.actuales, []);
  assert.equal(alertasBarrio(resumen(true), calma.actuales).nueva.id_zona, 'ZI-01');
});

// La app empaquetada (npm run dist en apps/escritorio) se abre de verdad: arranca su servidor y la ventana pide /api/estado.
const EXE = path.join(RAIZ, 'apps/escritorio/dist/win-unpacked/AlertMe.exe');
test('escritorio: dentro de la app instalada, /api/estado responde', {
  timeout: 120_000,
  skip: process.platform !== 'win32' || !fs.existsSync(EXE) ? 'sin la app empaquetada (cd apps/escritorio && npm run dist)' : false,
}, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alertme-app-'));
  const salida = path.join(dir, 'estado.json');
  try {
    const hijo = spawn(EXE, [], { env: { ...process.env, ALERTME_AUTOPRUEBA: salida, IA: 'off' }, stdio: 'ignore' });
    const plazo = setTimeout(() => hijo.kill(), 100_000);
    await new Promise((listo) => hijo.once('exit', listo));
    clearTimeout(plazo);
    const r = JSON.parse(fs.readFileSync(salida, 'utf8'));
    assert.equal(r.ok, true, r.error);
    assert.match(r.origen, /^http:\/\/127\.0\.0\.1:\d+$/);
    assert.ok(Number.isInteger(r.zonas) && r.zonas > 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
