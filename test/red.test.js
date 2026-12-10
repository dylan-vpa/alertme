// Red: el servidor escucha solo en este equipo por defecto, niega DEMO fuera de loopback y no se cae con un Host inválido.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const DB = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tp-red-')), 'auth.db');
const procesos = [];
after(() => procesos.forEach((p) => p.kill()));

async function puertoLibre() {
  const s = net.createServer(); await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  const { port } = s.address(); await new Promise((ok) => s.close(ok)); return port;
}
function arrancar(env) {
  const p = spawn(process.execPath, ['server/index.js'], { stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, APP_HOST: '', IA: 'off', AUTH_DB: DB, DEMO: '', AUTH_DEMO: '', HOST: '', CONV_DB: path.join(path.dirname(DB), 'conv.db'), NOTIF_DB: path.join(path.dirname(DB), 'bitacora.db'), MONITOREO: 'off', ...env } });
  procesos.push(p);
  let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  return { p, log: () => log };
}
async function esperar(base) {
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${base}/api/estado`)).ok) return; } catch {} await new Promise((r) => setTimeout(r, 150)); }
  throw new Error('no arrancó');
}
function crudo(port, texto) {
  return new Promise((ok, mal) => {
    const s = net.connect(port, '127.0.0.1', () => s.write(texto));
    let r = ''; s.on('data', (d) => { r += d; }); s.on('end', () => ok(r)); s.on('error', mal);
    setTimeout(() => { s.destroy(); ok(r); }, 3000);
  });
}

test('DEMO=1 con HOST no loopback: se niega a arrancar con un error claro', async () => {
  const { p, log } = arrancar({ PORT: String(await puertoLibre()), DEMO: '1', HOST: '0.0.0.0' });
  const codigo = await new Promise((ok) => p.on('exit', ok));
  assert.equal(codigo, 1);
  assert.match(log(), /DEMO=1 no se permite con HOST=0\.0\.0\.0/);
});

test('por defecto escucha en 127.0.0.1, y un Host inválido da 400 sin tumbar el proceso', async () => {
  const port = await puertoLibre();
  const { p, log } = arrancar({ PORT: String(port), DEMO: '1' });
  await esperar(`http://127.0.0.1:${port}`);
  assert.match(log(), /127\.0\.0\.1:\d+.*solo este equipo/);
  for (const host of ['[::1', 'a b', '%%%', 'x:99999999']) {
    const r = await crudo(port, `GET /api/estado HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
    assert.doesNotMatch(r, /^HTTP\/1\.1 5\d\d/, `Host ${host}: ${r.slice(0, 60)}`);
  }
  assert.equal(p.exitCode, null, 'el proceso sigue vivo');
  assert.equal((await fetch(`http://127.0.0.1:${port}/api/estado`)).status, 200);
});
