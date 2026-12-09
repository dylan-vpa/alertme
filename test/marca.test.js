// El producto se llama AlertMe. «Territorio Previene» es el nombre del reto: solo puede aparecer como «reto Territorio Previene».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve('web/dist');
const archivos = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? archivos(path.join(d, e.name)) : [path.join(d, e.name)]);

test('web/dist no muestra «Territorio Previene» como nombre del producto', { skip: !fs.existsSync(DIST) && 'sin build (npm run build)' }, () => {
  const malos = [];
  for (const f of archivos(DIST).filter((f) => /\.(js|html|webmanifest|json)$/.test(f))) {
    const s = fs.readFileSync(f, 'utf8');
    for (const m of s.matchAll(/Territorio Previene/g)) {
      const antes = s.slice(Math.max(0, m.index - 12), m.index);
      if (!/reto\s*[«"“]?\s*$/i.test(antes)) malos.push(`${path.relative(DIST, f)}: …${s.slice(Math.max(0, m.index - 40), m.index + 30)}…`);
    }
  }
  assert.deepEqual(malos, []);
  assert.match(fs.readFileSync(path.join(DIST, 'manifest.webmanifest'), 'utf8'), /"name": "AlertMe"/);
});
