// Genera web/src/mocks/*.json desde server/datos (stub o real) para que la interfaz trabaje sin API.
import fs from 'node:fs/promises';
import { cargarTodo } from '../server/datos/index.js';
const d = await cargarTodo();
await fs.mkdir('web/src/mocks', { recursive: true });
const w = (n, o) => fs.writeFile(`web/src/mocks/${n}.json`, JSON.stringify(o));
await w('inmuebles', d.inmuebles);
await w('plan', d.plan);
await w('indicadores', d.indicadores);
await w('zonas', d.zonas);
await w('modelo', d.modelo);
console.log('mocks:', d.inmuebles.length, 'inmuebles,', d.plan.length, 'zonas');
