import { Readable } from 'node:stream';
import { ErrorHttp } from '../../server/api/http.js';

/** Ejecuta las rutas reales de auth con una petición en memoria. */
export async function pedirAuth(auth, ruta, { method = 'POST', body, headers = {}, ip = '127.0.0.1' } = {}) {
  const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), {
    method, headers, socket: { remoteAddress: ip },
  });
  const res = {
    headers: {},
    setHeader(nombre, valor) { this.headers[nombre] = valor; },
    writeHead(status) { this.status = status; },
    end(datos) { this.body = JSON.parse(datos); },
  };
  try {
    await auth.manejar(req, res, new URL(ruta, 'http://localhost'), auth.contexto(req));
  } catch (e) {
    if (!(e instanceof ErrorHttp)) throw e;
    res.status = e.status;
    res.body = { error: e.message };
  }
  return res;
}
