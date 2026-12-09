// El OCR (docTR) devuelve una palabra por bloque: unirEnLineas las agrupa en líneas legibles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unirEnLineas } from '../server/ia/ocr.js';

test('OCR: agrupa palabras en líneas con bbox [x1,y1,x2,y2] o [x,y,ancho,alto]', () => {
  const xyxy = [{ text: 'mundo', bbox: [60, 10, 110, 30] }, { text: 'Hola', bbox: [5, 12, 55, 31] }, { text: 'abajo', bbox: [5, 50, 60, 70] }];
  const xywh = [{ text: 'mundo', bbox: [60, 100, 50, 20] }, { text: 'Hola', bbox: [5, 102, 50, 19] }, { text: 'abajo', bbox: [5, 150, 55, 20] }];
  assert.equal(unirEnLineas(xyxy), 'Hola mundo\nabajo');
  assert.equal(unirEnLineas(xywh), 'Hola mundo\nabajo');
});

test('OCR: sin bbox deja un bloque por línea y descarta vacíos', () => {
  assert.equal(unirEnLineas([{ text: 'a' }, { text: ' ' }, { text: 'b' }]), 'a\nb');
  assert.equal(unirEnLineas([]), '');
});
