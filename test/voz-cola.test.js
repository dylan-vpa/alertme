import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { crearRouter } from '../server/api/http.js';
import { rutasVoz } from '../server/api/voz.js';
import { crearColaVoz } from '../server/ia/voz.js';

test('la cola compartida de voz responde 503 y libera el cupo al desconectarse', { timeout: 5000 }, async () => {
  const router = crearRouter();
  const cola = crearColaVoz(3);
  const activas = Promise.withResolvers();
  const ejecutadas = [];
  let ingresadas = 0;
  const estado = () => ({ disponible: true });
  const trabajo = (motor) => (entrada, { signal }) => {
    ingresadas++;
    return cola(motor, async () => {
      const texto = String(entrada);
      ejecutadas.push(texto);
      if (texto.startsWith('activa')) await activas.promise;
      return { texto, wav: Buffer.alloc(0), modelo: 'prueba', segundos: 1, ms: 1 };
    }, signal);
  };
  rutasVoz(router, { estadoTranscribir: estado, estadoHablar: estado, transcribir: trabajo('stt'), hablar: trabajo('tts') });

  async function pedir(accion, texto) {
    const ruta = router.buscar('POST', `/api/voz/${accion}`);
    const req = Readable.from([Buffer.from(accion === 'hablar' ? JSON.stringify({ texto }) : texto)], { autoDestroy: false });
    req.complete = true;
    const res = Object.assign(new EventEmitter(), {
      writeHead(status) { this.status = status; },
      end(cuerpo) { this.cuerpo = cuerpo; },
    });
    const fin = ruta.fn({ req, res });
    await new Promise(setImmediate);
    return { req, res, fin };
  }

  const stt = await pedir('transcribir', 'activa STT');
  const tts = await pedir('hablar', 'activa TTS');
  const pendienteStt = await pedir('transcribir', 'cancelada STT');
  const pendienteTts = await pedir('hablar', 'cancelada TTS');
  const cierreReq = await pedir('hablar', 'cancelada por cierre de petición');
  const llena = await pedir('hablar', 'cola llena');
  try {
    assert.equal(ingresadas, 6);
    await llena.fin;
    assert.equal(llena.res.status, 503);
    const cuerpo = JSON.parse(llena.res.cuerpo);
    assert.equal(cuerpo.disponible, false);
    assert.match(cuerpo.motivo, /Intente de nuevo/);
    pendienteStt.req.emit('close');
    assert.equal((await pedir('transcribir', 'todavía llena')).res.status, 503);
    pendienteStt.req.emit('aborted');
    pendienteTts.res.emit('close');
    cierreReq.req.complete = false;
    cierreReq.req.emit('close');
    await Promise.all([pendienteStt.fin, pendienteTts.fin, cierreReq.fin]);
    assert.equal(pendienteStt.res.status, undefined);
    assert.equal(pendienteTts.res.status, undefined);
    assert.equal(cierreReq.res.status, undefined);
    const nueva = await pedir('hablar', 'admitida');
    assert.equal(nueva.res.status, undefined);
    activas.resolve();
    await nueva.fin;
    assert.equal(nueva.res.status, 200);
    assert.deepEqual(ejecutadas, ['activa STT', 'activa TTS', 'admitida']);
  } finally {
    activas.resolve();
    await Promise.all([stt.fin, tts.fin, pendienteStt.fin, pendienteTts.fin, cierreReq.fin]);
  }
});
