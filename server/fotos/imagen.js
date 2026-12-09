import { Readable } from 'node:stream';
import { crc32, createInflate } from 'node:zlib';
import { ErrorHttp } from '../api/http.js';
import { firma, MAX_PIXELES } from '../ia/ocr.js';

export const MAX_BYTES_FOTO = 10 * 1024 * 1024;
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const FORMATOS = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

function comprobar(condicion) {
  if (!condicion) throw new ErrorHttp(400, 'La foto está incompleta o tiene un formato inválido.');
}

function dimensiones(ancho, alto) {
  comprobar(ancho > 0 && alto > 0);
  if (ancho * alto > MAX_PIXELES) throw new ErrorHttp(413, 'La foto supera los 40 megapíxeles.');
  return { ancho, alto };
}

async function validarPixelesPng(bloques, { ancho, alto, bits, entrelazado }) {
  const pasos = entrelazado ? [
    [0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4],
    [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2],
  ] : [[0, 0, 1, 1]];
  const filas = pasos.filter(([x, y]) => x < ancho && y < alto).map(([x, y, dx, dy]) => ({
    bytes: 1 + Math.ceil(Math.ceil((ancho - x) / dx) * bits / 8),
    filas: Math.ceil((alto - y) / dy),
  }));
  let paso = 0, restante = 0;
  try {
    const flujo = Readable.from(bloques).pipe(createInflate());
    for await (const buf of flujo) {
      let pos = 0;
      while (pos < buf.length) {
        if (!restante) {
          comprobar(paso < filas.length && buf[pos] <= 4);
          restante = filas[paso].bytes;
          if (--filas[paso].filas === 0) paso++;
        }
        const n = Math.min(restante, buf.length - pos);
        restante -= n;
        pos += n;
      }
    }
    comprobar(paso === filas.length && restante === 0);
  } catch {
    comprobar(false);
  }
}

async function limpiarPng(buf) {
  comprobar(buf.subarray(0, 8).equals(PNG));
  const partes = [PNG];
  const datos = [];
  let tamano, bits, entrelazado, inicio = 8;
  while (inicio + 12 <= buf.length) {
    const largo = buf.readUInt32BE(inicio);
    const fin = inicio + 12 + largo;
    comprobar(fin <= buf.length);
    const tipo = buf.toString('ascii', inicio + 4, inicio + 8);
    comprobar(/^[A-Za-z]{4}$/.test(tipo) && crc32(buf.subarray(inicio + 4, fin - 4)) === buf.readUInt32BE(fin - 4));
    if (tipo === 'IHDR') {
      comprobar(inicio === 8 && largo === 13);
      tamano = dimensiones(buf.readUInt32BE(inicio + 8), buf.readUInt32BE(inicio + 12));
      const profundidad = buf[inicio + 16], color = buf[inicio + 17];
      const permitidas = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
      comprobar(permitidas[color]?.includes(profundidad) && buf[inicio + 18] === 0 && buf[inicio + 19] === 0 && buf[inicio + 20] <= 1);
      bits = profundidad * ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color]);
      entrelazado = buf[inicio + 20] === 1;
    }
    comprobar(tamano);
    if (tipo === 'IDAT' && largo) datos.push(buf.subarray(inicio + 8, fin - 4));
    if (['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(tipo)) partes.push(buf.subarray(inicio, fin));
    else comprobar(tipo[0] === tipo[0].toLowerCase());
    if (tipo === 'IEND') {
      comprobar(datos.length && largo === 0);
      await validarPixelesPng(datos, { ...tamano, bits, entrelazado });
      return { ...tamano, buffer: Buffer.concat(partes) };
    }
    inicio = fin;
  }
  comprobar(false);
}

function limpiarJpeg(buf) {
  const partes = [buf.subarray(0, 2)];
  let tamano, escaneo = false, cuantizacion = false, huffman = false, pos = 2;
  while (pos + 1 < buf.length) {
    const inicio = pos;
    comprobar(buf[pos++] === 0xff);
    while (buf[pos] === 0xff) pos++;
    const marca = buf[pos++];
    if (marca === 0xd9) {
      comprobar(tamano && escaneo);
      partes.push(buf.subarray(inicio, pos));
      return { ...tamano, buffer: Buffer.concat(partes) };
    }
    comprobar(pos + 2 <= buf.length);
    const largo = buf.readUInt16BE(pos);
    const fin = pos + largo;
    comprobar(largo >= 2 && fin <= buf.length);
    if ([0xc0, 0xc1, 0xc2].includes(marca)) {
      comprobar(!tamano && largo >= 11 && largo === 8 + 3 * buf[pos + 7]);
      tamano = dimensiones(buf.readUInt16BE(pos + 5), buf.readUInt16BE(pos + 3));
    }
    if (marca === 0xdb) cuantizacion = largo >= 67;
    if (marca === 0xc4) huffman = largo >= 19;
    if (marca === 0xda) {
      comprobar(tamano && cuantizacion && huffman && largo >= 8 && largo === 6 + 2 * buf[pos + 2]);
      pos = fin;
      // Dentro del flujo comprimido FF00 es un dato y FFD0–FFD7 son reinicios.
      while (pos + 1 < buf.length) {
        if (buf[pos] !== 0xff) { pos++; continue; }
        const siguiente = buf[pos + 1];
        if (siguiente !== 0 && (siguiente < 0xd0 || siguiente > 0xd7)) break;
        pos += 2;
      }
      comprobar(pos > fin);
      escaneo = true;
    } else {
      pos = fin;
    }
    if ([0xc0, 0xc1, 0xc2, 0xc4, 0xda, 0xdb, 0xdd].includes(marca)) partes.push(buf.subarray(inicio, pos));
    else comprobar(marca === 0xfe || (marca >= 0xe0 && marca <= 0xef));
  }
  comprobar(false);
}

function limpiarWebp(buf) {
  const limite = buf.readUInt32LE(4) + 8;
  comprobar(limite >= 20 && limite <= buf.length);
  const partes = [Buffer.from(buf.subarray(0, 12))];
  let tamano, extendido, alfa = false, pos = 12;
  while (pos + 8 <= limite) {
    const tipo = buf.toString('ascii', pos, pos + 4);
    const largo = buf.readUInt32LE(pos + 4);
    const d = pos + 8;
    const fin = d + largo + (largo % 2);
    comprobar(fin <= limite);
    const bloque = buf.subarray(pos, fin);
    if (tipo === 'VP8X') {
      comprobar(pos === 12 && largo === 10 && (buf[d] & 2) === 0);
      extendido = dimensiones(1 + buf.readUIntLE(d + 4, 3), 1 + buf.readUIntLE(d + 7, 3));
      const limpio = Buffer.from(bloque);
      limpio[8] &= 0x10; // Conserva únicamente la bandera de transparencia.
      limpio.fill(0, 9, 12);
      partes.push(limpio);
    }
    if (tipo === 'ALPH') {
      comprobar(extendido && !alfa && !tamano && largo > 1);
      alfa = true;
      partes.push(bloque);
    }
    if (tipo === 'VP8 ') {
      comprobar(!tamano && largo > 10 && (buf[d] & 1) === 0 && buf.readUIntBE(d + 3, 3) === 0x9d012a);
      comprobar((buf.readUIntLE(d, 3) >>> 5) <= largo - 10);
      tamano = dimensiones(buf.readUInt16LE(d + 6) & 0x3fff, buf.readUInt16LE(d + 8) & 0x3fff);
      partes.push(bloque);
    }
    if (tipo === 'VP8L') {
      comprobar(!tamano && !alfa && largo > 5 && buf[d] === 0x2f);
      const bits = buf.readUInt32LE(d + 1);
      comprobar(bits >>> 29 === 0);
      tamano = dimensiones(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff));
      partes.push(bloque);
    }
    comprobar(tipo !== 'ANIM' && tipo !== 'ANMF');
    pos = fin;
  }
  comprobar(pos === limite && tamano && (!extendido || (tamano.ancho === extendido.ancho && tamano.alto === extendido.alto)));
  const limpio = Buffer.concat(partes);
  limpio.writeUInt32LE(limpio.length - 8, 4);
  return { ...tamano, buffer: limpio };
}

/** Conserva solo bloques necesarios para decodificar los píxeles. Desarta EXIF, GPS, XMP y comentarios. */
export async function sanearFoto(buf) {
  if (!Buffer.isBuffer(buf)) throw new ErrorHttp(400, 'Adjunte una foto.');
  if (buf.length > MAX_BYTES_FOTO) throw new ErrorHttp(413, 'La foto supera los 10 MB.');
  const formato = firma(buf);
  if (!Object.hasOwn(FORMATOS, formato)) throw new ErrorHttp(415, 'Adjunte una foto JPEG, PNG o WebP.');
  const sanear = { jpg: limpiarJpeg, png: limpiarPng, webp: limpiarWebp }[formato];
  return { ...await sanear(buf), formato, mime: FORMATOS[formato] };
}
