// .env se carga antes de los módulos que leen variables al importarse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RAIZ = path.resolve('.');

test('server/index.js importa server/env.js antes que cualquier otro módulo', () => {
  const imports = fs.readFileSync(path.join(RAIZ, 'server/index.js'), 'utf8').match(/^import .*$/gm);
  assert.equal(imports[0], "import './env.js';");
});

test('env.js carga .env del directorio actual y respeta las variables ya definidas', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tp-env-'));
  fs.writeFileSync(path.join(dir, '.env'), 'PRUEBA_ENV_A=desde-env\nPRUEBA_ENV_B=desde-env\n');
  const codigo = `await import(${JSON.stringify(pathToFileURL(path.join(RAIZ, 'server/env.js')).href)}); console.log(process.env.PRUEBA_ENV_A + '|' + process.env.PRUEBA_ENV_B);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', codigo], { cwd: dir, encoding: 'utf8', env: { ...process.env, PRUEBA_ENV_B: 'desde-shell' } });
  assert.equal(r.stdout.trim(), 'desde-env|desde-shell', r.stderr);
  const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.start, /--env-file-if-exists=\.env/);
});
