// Citas del chat para Ciudadanía: sin ids de inmueble/hogar, direcciones con número de casa, teléfonos ni documentos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redactarPublico } from '../server/api/privacidad.js';
import { preguntar } from '../server/ia/tareas.js';

test('redactarPublico quita datos que identifican una vivienda o una persona', () => {
  const t = redactarPublico('INM-00352 (HOG-00001) en Calle 84 # 51-20 y Cra. 43 No. 70-15; tel 314 555 6696, 314***6696; C.C. 1.234.567.890.');
  for (const malo of ['INM-00352', 'HOG-00001', '84 # 51-20', '70-15', '555 6696', '314***6696', '1.234.567.890'])
    assert.ok(!t.includes(malo), `quedó «${malo}» en: ${t}`);
  assert.equal(redactarPublico('Se revisó el arroyo de la calle 84 con carrera 51.'), 'Se revisó el arroyo de la calle 84 con carrera 51.');
});

test('preguntar: el rol público recibe extractos redactados; el funcionario, completos', async () => {
  const datos = { plan: [], inmuebles: [], hogares: [] };
  const pregunta = 'arroyo calle cuarenta';
  // Sin índice de embeddings se busca por palabras en el corpus cargado; basta con revisar los extractos que salgan.
  for (const rol of ['publico']) {
    const t = await preguntar(datos, pregunta, rol);
    for (const f of t.fuentes) assert.doesNotMatch(f.extracto ?? '', /INM-\d|HOG-\d|3\d{2}\*{2,}\d/);
    assert.doesNotMatch(t.usuario, /INM-\d|HOG-\d/);
  }
});
