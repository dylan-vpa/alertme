import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { crc32, deflateSync } from 'node:zlib';
import { crearAuth } from '../server/auth/index.js';
import { crearRutas } from '../server/api/rutas.js';
import { sanearFoto, MAX_BYTES_FOTO } from '../server/fotos/imagen.js';
import { interpretarRespuestas, validarAnalisis } from '../server/ia/vision.js';
import usuarios from './fixtures/auth-prueba.json' with { type: 'json' };

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'alertme-fotos-test-'));
process.env.FOTOS_DIR = path.join(dir, 'fotos');
process.env.REPORTES_ARCHIVO = path.join(dir, 'reportes.json');
process.env.VISITAS_ARCHIVO = path.join(dir, 'visitas.json');
process.env.QVAC_MODELOS_DIR = path.join(dir, 'modelos-vacios');
process.env.IA_VISION_MODELO = 'visionpsy_nano';
process.env.IA_PERMITIR_DESCARGA = '1';
delete process.env.IA;

const inmueble = { id_inmueble: 'INM-00001', barrio: 'Loma Verde', localidad: 'Prueba', id_zona: 'ZI-01', nivel: 'alto' };
const manejar = crearRutas({ plan: [], zonas: { features: [] }, inmuebles: [inmueble], hogares: [] });
const auth = crearAuth({ archivo: path.join(dir, 'auth.db'), demo: false });
await auth.almacen.crear(usuarios.campo);
await auth.almacen.crear(usuarios.prevencion);
after(async () => {
  auth.almacen.cerrar();
  await fs.rm(dir, { recursive: true, force: true });
});

// TIFF con punteros IFD válidos y dos referencias GPS, colocado en los contenedores PNG, JPEG y WebP.
const exif = Buffer.from('49492a0008000000010025880400010000001a00000000000000020001000200020000004e00000003000200020000005700000000000000', 'hex');
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q==', 'base64');
const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==', 'base64');

function bloquePng(tipo, datos = Buffer.alloc(0)) {
  const cabecera = Buffer.alloc(8);
  cabecera.writeUInt32BE(datos.length);
  cabecera.write(tipo, 4);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([cabecera.subarray(4), datos])));
  return Buffer.concat([cabecera, datos, crc]);
}

function png({ ancho = 1, alto = 1, datos = deflateSync(Buffer.from([0, 0])), metadatos = false } = {}) {
  const cabecera = Buffer.alloc(13);
  cabecera.writeUInt32BE(ancho);
  cabecera.writeUInt32BE(alto, 4);
  cabecera[8] = 8;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), bloquePng('IHDR', cabecera),
    ...(metadatos ? [bloquePng('eXIf', exif), bloquePng('tEXt', Buffer.from('Comentario\0Privado'))] : []),
    bloquePng('IDAT', datos), bloquePng('IEND'),
  ]);
}

test('borra bloques EXIF, las referencias GPS y cualquier sobrante antes de guardar', async () => {
  const exifJpeg = Buffer.concat([Buffer.from('Exif\0\0'), exif]);
  const app = Buffer.from([0xff, 0xe1, 0, exifJpeg.length + 2]);
  const webpConExif = Buffer.concat([webp.subarray(0, webp.readUInt32LE(4) + 8), Buffer.from('EXIF'), Buffer.alloc(4), exif]);
  webpConExif.writeUInt32LE(webpConExif.length - 8, 4);
  webpConExif.writeUInt32LE(exif.length, webpConExif.length - exif.length - 4);
  for (const [foto, formato] of [
    [Buffer.concat([jpeg.subarray(0, 2), app, exifJpeg, jpeg.subarray(2), exif]), 'jpg'],
    [png({ metadatos: true }), 'png'],
    [webpConExif, 'webp'],
  ]) {
    assert.ok(foto.includes(exif));
    const limpia = await sanearFoto(foto);
    assert.equal(limpia.formato, formato);
    assert.equal(limpia.ancho, 1);
    assert.equal(limpia.alto, 1);
    assert.equal(limpia.buffer.includes(exif), false);
    assert.doesNotMatch(limpia.buffer.toString('latin1'), /Exif|EXIF|eXIf|Privado/);
    assert.deepEqual((await sanearFoto(limpia.buffer)).buffer, limpia.buffer);
  }
});

test('rechaza fotos falsas, archivos truncados y excesos de bytes o píxeles', async () => {
  await assert.rejects(sanearFoto(Buffer.from('<svg/>')), { status: 415 });
  await assert.rejects(sanearFoto(Buffer.from('ffd8ffe1', 'hex')), { status: 400 });
  await assert.rejects(sanearFoto(png({ datos: Buffer.from('simulado') })), { status: 400 });
  await assert.rejects(sanearFoto(png({ ancho: 10_000, alto: 5_000 })), { status: 413 });
  await assert.rejects(sanearFoto(Buffer.alloc(MAX_BYTES_FOTO + 1)), { status: 413 });
});

// Fetch en memoria, con los mismos middleware de sesión, CSRF y rutas que usa el servidor.
async function fetchSimulado(ruta, { method = 'GET', body, headers = {} } = {}) {
  const pedazos = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const req = Object.assign(Readable.from(pedazos), {
    method, headers: { host: 'localhost', 'content-type': 'application/json', ...headers },
    socket: { remoteAddress: '127.0.0.1' },
  });
  const salida = [];
  const h = new Headers();
  const res = Object.assign(new Writable({ write(buf, _encoding, fin) { salida.push(buf); fin(); } }), {
    statusCode: 200,
    setHeader(k, v) { for (const valor of [v].flat()) h.append(k, valor); },
    setHeaders(h2) { for (const [k, v] of h2) h.set(k, v); },
    writeHead(status, headers) {
      this.statusCode = status;
      this.headersSent = true;
      for (const [k, v] of Object.entries(headers ?? {})) h.set(k, v);
    },
  });
  const url = new URL(ruta, 'http://localhost');
  const ctx = auth.contexto(req);
  try {
    if (!await auth.manejar(req, res, url, ctx)) await manejar(req, res, url, ctx.rol);
  } catch (e) {
    if (!e.status) throw e;
    res.writeHead(e.status);
    res.end(JSON.stringify({ error: e.message }));
  }
  return new Response(Buffer.concat(salida), { status: res.statusCode, headers: h });
}

async function sesion(u) {
  const r = await fetchSimulado('/api/auth/login', { method: 'POST', body: { usuario: u.usuario, clave: u.clave } });
  assert.equal(r.status, 200);
  return { cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), 'x-csrf': (await r.json()).csrf };
}

const carga = { foto: png({ metadatos: true }).toString('base64'), id_inmueble: inmueble.id_inmueble, ubicacion: { lat: 10.9, lon: -74.8 } };
const resultado = {
  hallazgos: [{ tipo: 'grieta', confianza: 0.9 }], descripcion: 'Grieta en el muro.',
  recomendacion: 'Verificar en sitio.', requiere_visita: true,
};

test('Campo y Prevención guardan y consultan la foto. Público, origen ajeno y sesión sin CSRF reciben 403', async () => {
  const campo = await sesion(usuarios.campo);
  const prevencion = await sesion(usuarios.prevencion);
  const subir = (headers) => fetchSimulado('/api/fotos', { method: 'POST', body: carga, headers });
  assert.equal((await subir({ 'x-rol': 'campo' })).status, 403);
  assert.equal((await subir({ cookie: campo.cookie })).status, 403);
  assert.equal((await subir({ ...campo, origin: 'https://otro.invalid' })).status, 403);
  const r = await subir(campo);
  assert.equal(r.status, 201);
  const creada = await r.json();
  assert.equal(creada.ubicacion, undefined);
  const ruta = `/api/fotos/${creada.id}`;
  for (const recurso of [ruta, `${ruta}/imagen`, '/api/fotos?id_inmueble=INM-00001'])
    assert.equal((await fetchSimulado(recurso)).status, 403);
  const archivo = await fetchSimulado(`${ruta}/imagen`, { headers: prevencion });
  assert.equal(archivo.headers.get('Content-Type'), 'image/png');
  assert.equal(archivo.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(Buffer.from(await archivo.arrayBuffer()), png());
  const adjunto = { method: 'POST', body: { fotoId: creada.id } };
  assert.equal((await fetchSimulado('/api/chat', adjunto)).status, 403);
  const chat = await fetchSimulado('/api/chat', { ...adjunto, headers: campo });
  assert.equal(chat.status, 200);
  assert.match(await chat.text(), /pendiente de revisión humana/);
  const foto = await (await fetchSimulado(ruta, { headers: prevencion })).json();
  assert.deepEqual(foto.analisis, { estado: 'sin_modelo' });
  const revision = await fetchSimulado(`${ruta}/revision`, { method: 'PATCH', headers: prevencion, body: { resultado } });
  assert.equal(revision.status, 200);
  const revisada = await revision.json();
  assert.deepEqual(revisada.analisis, { estado: 'sin_modelo' });
  assert.deepEqual(revisada.revision.resultado, resultado);
  assert.equal(revisada.revision.usuario, usuarios.prevencion.usuario);
  const lista = await (await fetchSimulado('/api/fotos?id_inmueble=INM-00001', { headers: campo })).json();
  assert.deepEqual(lista, [{ id: creada.id, fecha: creada.fecha }]);
  const visita = await fetchSimulado('/api/visitas', { method: 'POST', headers: campo, body: {
    id_inmueble: inmueble.id_inmueble, fotoId: creada.id, estado_estructural: 'Malo', material: 'Madera',
    tiene_muro: false, requiere_reubicacion: false, observaciones: '',
  } });
  assert.equal(visita.status, 201);
  assert.equal((await visita.json()).fotoId, creada.id);
});

test('reporte con foto solo entrega el radicado. El equipo sí ve la foto y la ubicación consentida', async () => {
  const r = await fetchSimulado('/api/publico/reportes', { method: 'POST', body: {
    barrio: inmueble.barrio, tipo: 'grieta', foto: carga.foto, compartir_ubicacion: true, ubicacion: carga.ubicacion,
  } });
  assert.equal(r.status, 201);
  const resultadoPublico = await r.json();
  // Al ciudadano solo vuelven el radicado y los datos que él mismo escribió: nunca la foto ni su ubicación.
  assert.deepEqual(Object.keys(resultadoPublico).sort(), ['barrio', 'estado', 'estado_texto', 'fecha', 'radicado', 'tipo', 'tipo_texto']);
  const estado = await (await fetchSimulado(`/api/publico/reportes/${resultadoPublico.radicado}`)).json();
  assert.equal(estado.fotoId, undefined);
  assert.equal(estado.ubicacion, undefined);
  const headers = await sesion(usuarios.campo);
  const [reporte] = await (await fetchSimulado('/api/reportes', { headers })).json();
  const foto = await (await fetchSimulado(`/api/fotos/${reporte.fotoId}`, { headers })).json();
  assert.equal(foto.tipo, 'reporte');
  assert.deepEqual(foto.ubicacion, carga.ubicacion);
});

test('valida tipos de hallazgo, una confianza de 0 a 1 y el resto de la estructura', () => {
  assert.deepEqual(validarAnalisis({ ...resultado, dato_extra: 'descartar' }), resultado);
  for (const confianza of [-0.1, 1.1, '0.9', NaN])
    assert.equal(validarAnalisis({ ...resultado, hallazgos: [{ tipo: 'grieta', confianza }] }), null);
  assert.equal(validarAnalisis({ ...resultado, hallazgos: [{ tipo: 'inventado', confianza: 0.8 }] }), null);
  assert.equal(validarAnalisis({ ...resultado, requiere_visita: 'sí' }), null);
});

test('las respuestas reales del modelo de visión se pasan a hallazgos con reglas fijas', () => {
  // Respuestas tomadas de una corrida real de VisionPsy Nano sobre una foto de muro con grieta.
  const grieta = interpretarRespuestas('A black, jagged crack runs vertically down the center of a brick wall.', 'crack');
  assert.deepEqual(grieta.hallazgos, [{ tipo: 'grieta', confianza: 0.8 }]);
  assert.equal(grieta.requiere_visita, true);
  assert.match(grieta.descripcion, /en inglés/);
  assert.ok(validarAnalisis(grieta));
  // «No» como respuesta y una descripción sin indicios: no se inventan hallazgos.
  const nada = interpretarRespuestas('A row of colorful houses against a blue sky.', 'No');
  assert.deepEqual(nada.hallazgos, []);
  assert.equal(nada.requiere_visita, false);
  assert.ok(validarAnalisis(nada));
  // Solo la descripción lo menciona: confianza baja y sin visita automática.
  const basura = interpretarRespuestas('Colorful trash floating in a stream.', 'none');
  assert.deepEqual(basura.hallazgos, [{ tipo: 'basura_en_cauce', confianza: 0.4 }]);
  assert.equal(basura.requiere_visita, false);
  // Respuesta vacía del modelo: descripción explícita, nunca texto inventado.
  assert.equal(interpretarRespuestas('', '').descripcion, 'El modelo local no describió la foto.');
});
