import { ErrorHttp } from '../api/http.js';
import { MAX_BYTES_FOTO } from './imagen.js';

const BASE64_MAX = Math.ceil(MAX_BYTES_FOTO / 3) * 4;
const MAX_CUERPO = BASE64_MAX + 8192;

/** Lee JSON acotado en bytes y permite devolver 413 antes de que termine una carga excesiva. */
export function leerCargaFoto(req) {
  if (req.headers['content-type'] && !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']))
    throw new ErrorHttp(415, 'Envíe la foto en un formulario JSON.');
  return new Promise((resolve, reject) => {
    const partes = [];
    let bytes = 0;
    const excedido = () => reject(new ErrorHttp(413, 'El envío supera el tamaño permitido.'));
    if (Number(req.headers['content-length']) > MAX_CUERPO) {
      req.resume();
      return excedido();
    }
    req.on('data', (parte) => {
      bytes += parte.length;
      if (bytes > MAX_CUERPO) { partes.length = 0; excedido(); }
      else partes.push(Buffer.isBuffer(parte) ? parte : Buffer.from(parte));
    });
    req.on('error', reject);
    req.on('end', () => {
      if (bytes > MAX_CUERPO) return;
      try {
        const body = JSON.parse(Buffer.concat(partes).toString('utf8'));
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
        if (body.foto == null && bytes > 4096) return excedido();
        resolve(body);
      } catch {
        reject(new ErrorHttp(400, 'El cuerpo debe ser un objeto JSON válido.'));
      }
    });
  });
}

export function decodificarFoto(valor) {
  if (typeof valor !== 'string' || !valor) throw new ErrorHttp(400, 'Adjunte una foto en base64.');
  if (valor.length > BASE64_MAX) throw new ErrorHttp(413, 'La foto supera los 10 MB.');
  const b64 = valor.replace(/={1,2}$/, '');
  if (valor.length % 4 !== 0 || /[^A-Za-z0-9+/]/.test(b64))
    throw new ErrorHttp(400, 'La foto no tiene un base64 válido.');
  const foto = Buffer.from(valor, 'base64');
  if (!foto.length || foto.toString('base64') !== valor) throw new ErrorHttp(400, 'La foto no tiene un base64 válido.');
  if (foto.length > MAX_BYTES_FOTO) throw new ErrorHttp(413, 'La foto supera los 10 MB.');
  return foto;
}

export function ubicacionAceptada(body) {
  if (body.compartir_ubicacion !== true) return undefined;
  const { lat, lon } = body.ubicacion ?? {};
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180)
    throw new ErrorHttp(400, 'Indique coordenadas válidas para compartir la ubicación.');
  return { lat, lon };
}
