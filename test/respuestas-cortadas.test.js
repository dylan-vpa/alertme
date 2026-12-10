// Respuestas del chat que se cortaban: el tope de tokens de cada tarea era también un corte duro y la caché guardaba
// el texto a medias. Ahora el tope tiene holgura, se muestra frase por frase y un corte se recorta a la última frase.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.IA = 'off';
const { finDeFrase, topeTokens } = await import('../server/ia/qvac.js');
const { pareceCortado } = await import('../server/ia/respuestas.js');

test('el tope real de tokens tiene holgura: el doble de la tarea y al menos 600', () => {
  assert.equal(topeTokens(170), 600);
  assert.equal(topeTokens(400), 800);
});

test('finDeFrase: hasta la última frase completa, sin cortar cifras', () => {
  const corta = (t) => t.slice(0, finDeFrase(t));
  assert.equal(corta('Hay 20 críticos. El costo es de $1.146.723.88'), 'Hay 20 críticos.');
  assert.equal(corta('Prioridades:\n1. San Isidro\n2. La Lu'), 'Prioridades:\n1. San Isidro\n');
  assert.equal(corta('sin final'), '');
});

test('pareceCortado reconoce las respuestas guardadas a medias', () => {
  assert.equal(pareceCortado('con un costo-eficiente de $1.146.723.88'), true);
  assert.equal(pareceCortado('**Justificación del plan de gestión'), true);
  assert.equal(pareceCortado('El plan baja los críticos de 110 a 5.'), false);
  assert.equal(pareceCortado('Qué hacer:\n- Llame al 123'), false, 'una viñeta sin punto no es un corte');
});
