// Utilidades HTTP mínimas sobre node:http (sin dependencias).

const ORIGENES = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map((s) => s.trim());

export function cors(req, res) {
  const o = req.headers.origin;
  if (o && ORIGENES.includes(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Rol, X-Usuario, X-CSRF');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Max-Age', '600');
    res.setHeader('Access-Control-Expose-Headers', 'X-Rol-Efectivo');
  }
}

export function json(res, obj, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

export class ErrorHttp extends Error {
  constructor(status, mensaje, detalles) { super(mensaje); this.status = status; this.detalles = detalles; }
}

export function leerBody(req, max = 64 * 1024) {
  return new Promise((ok, mal) => {
    let b = '';
    req.on('data', (c) => { b += c; if (b.length > max) { mal(new ErrorHttp(413, 'Cuerpo demasiado grande')); req.destroy(); } });
    req.on('end', () => {
      if (!b.trim()) return ok({});
      try { ok(JSON.parse(b)); } catch { mal(new ErrorHttp(400, 'El cuerpo debe ser JSON válido')); }
    });
    req.on('error', mal);
  });
}

/** Cuerpo binario (audio, imágenes) en memoria, con tope de tamaño. Nunca se escribe en disco. */
export function leerBinario(req, max = 4 * 1024 * 1024) {
  return new Promise((ok, mal) => {
    const partes = [];
    let n = 0;
    req.on('data', (c) => { n += c.length; if (n > max) { mal(new ErrorHttp(413, `El archivo pasa de ${Math.round(max / 1024 / 1024)} MB`)); req.destroy(); return; } partes.push(c); });
    req.on('end', () => ok(Buffer.concat(partes)));
    req.on('error', mal);
  });
}

/** Enrutador mínimo: rutas con parámetros `:id`. */
export function crearRouter() {
  const rutas = [];
  const add = (metodo, patron, fn) => {
    const claves = [];
    const re = new RegExp('^' + patron.replace(/:(\w+)/g, (_, k) => { claves.push(k); return '([^/]+)'; }) + '/?$');
    rutas.push({ metodo, re, claves, fn });
  };
  return {
    get: (p, fn) => add('GET', p, fn),
    post: (p, fn) => add('POST', p, fn),
    patch: (p, fn) => add('PATCH', p, fn),
    put: (p, fn) => add('PUT', p, fn),
    delete: (p, fn) => add('DELETE', p, fn),
    buscar(metodo, pathname) {
      let existe = false;
      for (const r of rutas) {
        const m = pathname.match(r.re);
        if (!m) continue;
        existe = true;
        if (r.metodo !== metodo) continue;
        return { fn: r.fn, params: Object.fromEntries(r.claves.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
      }
      return existe ? { metodoNoPermitido: true } : null;
    },
  };
}
