import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cargarTodo } from '../server/datos/index.js';
import { leerMetadatos } from '../server/fotos/metadatos.js';
import { verificarReporte } from '../server/api/verificacion-reportes.js';

// JPEG mínimo con APP1 Exif: marca/modelo, programa, fecha de toma y GPS (little endian).
function jpegConExif({ lat, lon, fecha = '2026:12:10 09:30:00', programa = 'Android 15' }) {
  const ent = [];
  const datos = [];
  let off = 0;
  const base = 8;
  const ascii = (s) => Buffer.from(`${s}\0`, 'latin1');
  const rac = (vals) => { const b = Buffer.alloc(8 * vals.length); vals.forEach(([n, d], i) => { b.writeUInt32LE(n, 8 * i); b.writeUInt32LE(d, 8 * i + 4); }); return b; };
  // Diseño: IFD0 (5 entradas) | IFD Exif (1) | IFD GPS (4) | datos
  const ifd0 = 8, n0 = 5, ifdExif = ifd0 + 2 + n0 * 12 + 4, nE = 1, ifdGps = ifdExif + 2 + nE * 12 + 4, nG = 4;
  off = ifdGps + 2 + nG * 12 + 4;
  const blob = (buf) => { const o = off; datos.push(buf); off += buf.length; return o; };
  const e = (tag, tipo, n, valorOff) => ({ tag, tipo, n, valorOff });
  const marca = ascii('Samsung'), modelo = ascii('SM-A546'), prog = ascii(programa), f = ascii(fecha);
  ent.push([ifd0, [e(0x010f, 2, marca.length, blob(marca)), e(0x0110, 2, modelo.length, blob(modelo)), e(0x0131, 2, prog.length, blob(prog)), e(0x8769, 4, 1, ifdExif), e(0x8825, 4, 1, ifdGps)]]);
  ent.push([ifdExif, [e(0x9003, 2, f.length, blob(f))]]);
  const g = (v) => { const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60 * 100); return rac([[d, 1], [m, 1], [s, 100]]); };
  ent.push([ifdGps, [e(1, 2, 2, Buffer.from(lat >= 0 ? 'N\0' : 'S\0').readUInt16LE(0) | 0), e(2, 5, 3, blob(g(lat))), e(3, 2, 2, Buffer.from(lon >= 0 ? 'E\0' : 'W\0').readUInt16LE(0) | 0), e(4, 5, 3, blob(g(lon)))]]);
  const tiff = Buffer.alloc(off);
  tiff.write('II', 0, 'latin1'); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(ifd0, 4);
  for (const [pos, lista] of ent) {
    tiff.writeUInt16LE(lista.length, pos);
    lista.forEach((x, i) => {
      const p = pos + 2 + i * 12;
      tiff.writeUInt16LE(x.tag, p); tiff.writeUInt16LE(x.tipo, p + 2); tiff.writeUInt32LE(x.n, p + 4);
      if (x.tipo === 2 && x.n <= 4) tiff.writeUInt16LE(x.valorOff, p + 8); else tiff.writeUInt32LE(x.valorOff, p + 8);
    });
  }
  let o = ifdGps + 2 + nG * 12 + 4;
  for (const d of datos) { d.copy(tiff, o); o += d.length; }
  void base;
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const largo = Buffer.alloc(2); largo.writeUInt16BE(app1.length + 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), largo, app1, Buffer.from([0xff, 0xd9])]);
}

test('Metadatos: lee cámara, programa, fecha de toma y GPS de una foto', () => {
  const m = leerMetadatos(jpegConExif({ lat: 10.9878, lon: -74.7889 }));
  assert.ok(m.tiene_exif);
  assert.equal(m.camara, 'Samsung SM-A546');
  assert.equal(m.fecha_toma, '2026-12-10T14:30:00.000Z');
  assert.ok(Math.abs(m.gps.lat - 10.9878) < 1e-3 && Math.abs(m.gps.lon + 74.7889) < 1e-3);
  assert.equal(leerMetadatos(jpegConExif({ lat: 1, lon: 1, programa: 'Adobe Photoshop 25.0' })).editor, 'Photoshop');
  assert.equal(leerMetadatos(Buffer.from('nada')).tiene_exif, false);
  assert.equal(leerMetadatos(Buffer.from('<x:xmpmeta>trainedAlgorithmicMedia</x:xmpmeta>')).marca_ia, 'trainedAlgorithmicMedia');
});

test('Verificación: verificado con GPS en el barrio y foto reciente; dudoso si no cuadra; sin verificar sin metadata', async () => {
  const datos = await cargarTodo();
  const ahora = Date.parse('2026-12-11T12:00:00Z');
  // Centro de un barrio con viviendas (promedio de sus casas).
  const casas = datos.inmuebles.filter((x) => Number.isFinite(x.lon));
  const barrio = casas[0].barrio;
  const del = casas.filter((x) => x.barrio === barrio);
  const c = { lat: del.reduce((s, x) => s + x.lat, 0) / del.length, lon: del.reduce((s, x) => s + x.lon, 0) / del.length };
  const base = { tiene_exif: true, fecha_toma: '2026-12-10T14:30:00.000Z', camara: 'X', programa: null, gps: c, marca_ia: null, editor: null };

  const ok = verificarReporte(datos, { barrio, meta: base, ahora });
  assert.equal(ok.estado, 'verificado', ok.motivos.join(' | '));

  assert.equal(verificarReporte(datos, { barrio, meta: { ...base, fecha_toma: '2025-01-01T00:00:00Z' }, ahora }).estado, 'dudoso');
  assert.equal(verificarReporte(datos, { barrio, meta: { ...base, editor: 'Photoshop' }, ahora }).estado, 'dudoso');
  assert.equal(verificarReporte(datos, { barrio, meta: { ...base, marca_ia: 'c2pa' }, ahora }).estado, 'dudoso');
  assert.equal(verificarReporte(datos, { barrio, meta: { ...base, gps: { lat: 4.61, lon: -74.08 } }, ahora }).estado, 'dudoso'); // Bogotá
  assert.equal(verificarReporte(datos, { barrio, meta: base, duplicada: true, ahora }).estado, 'dudoso');

  const sinMeta = verificarReporte(datos, { barrio, meta: { tiene_exif: false, gps: null, fecha_toma: null }, ahora });
  assert.equal(sinMeta.estado, 'sin_verificar');
  assert.match(sinMeta.motivos.join(' '), /WhatsApp/);
  // Sin metadata pero con la ubicación de WhatsApp en el barrio: verificado.
  assert.equal(verificarReporte(datos, { barrio, meta: { tiene_exif: false }, ubicacion: c, ahora }).estado, 'verificado');
  assert.equal(verificarReporte(datos, { barrio, ahora }).estado, 'sin_verificar');
});
