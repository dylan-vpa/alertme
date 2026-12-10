// Puerta pública del túnel ngrok hacia AlertMe (127.0.0.1:4321).
// 1) Webhooks (SendBlue, Meta, voz de Twilio): pasan tal cual.
// 2) Todo lo demás se sirve como la app interna (Host = APP_HOST), con login obligatorio (el servidor no tiene DEMO):
//    se reescriben Host/Origin para que el chequeo de mismo origen y el CSRF del servidor sigan funcionando,
//    se quita X-Rol (sin rol por cabecera) y hay límite de peticiones por IP real (la que manda ngrok).
import http from 'node:http';
const DESTINO = { host: '127.0.0.1', port: Number(process.env.PUERTA_DESTINO_PUERTO ?? 4321) };
// PUERTA_ESQUEMA=http para servir en la red local (wifi) sin túnel; por defecto https (detrás de ngrok o Cloudflare).
const ESQUEMA = process.env.PUERTA_ESQUEMA === 'http' ? 'http' : 'https';
const APP_HOST = process.env.APP_HOST || 'app.localhost:4321';
const WEBHOOK = (m, p) => (m === 'POST' && p === '/api/canales/sendblue/entrante')
  || (m === 'POST' && (p === '/api/canales/voz/entrante' || p === '/api/canales/voz/opcion'))
  || (m === 'GET' && /^\/api\/canales\/voz\/audio\/[0-9a-f-]{36}$/.test(p))
  || ((m === 'GET' || m === 'POST') && /^\/api\/canales\/meta\/whatsapp\/[0-9a-f]{40}$/.test(p));

// Límite por IP: 600 peticiones/min en general y 10 intentos de login/min.
const cuentas = new Map();
function excede(clave, max) {
  const ahora = Date.now(), c = cuentas.get(clave);
  if (!c || ahora - c.desde > 60_000) { cuentas.set(clave, { desde: ahora, n: 1 }); return false; }
  return ++c.n > max;
}
setInterval(() => { const corte = Date.now() - 60_000; for (const [k, c] of cuentas) if (c.desde < corte) cuentas.delete(k); }, 60_000).unref();

http.createServer((req, res) => {
  const ruta = new URL(req.url, 'http://x').pathname;
  const { 'x-rol': _r, 'x-usuario': _u, host, ...headers } = req.headers;
  const publico = `${ESQUEMA}://${host}`;
  if (!WEBHOOK(req.method, ruta)) {
    const ip = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || 'sin-ip';
    if (excede(`g:${ip}`, 600) || (ruta === '/api/auth/login' && excede(`l:${ip}`, 10))) {
      res.writeHead(429, { 'Retry-After': '60' }).end('Demasiadas peticiones'); return;
    }
    headers.host = APP_HOST;
    if (headers.origin === publico) headers.origin = `http://${APP_HOST}`;
    if (headers.referer?.startsWith(`${publico}/`)) headers.referer = `http://${APP_HOST}/` + headers.referer.slice(`${publico}/`.length);
  }
  const sal = http.request({ ...DESTINO, method: req.method, path: req.url, headers }, (r) => {
    const h = { ...r.headers };
    if (h.location) h.location = String(h.location).replace(`http://${APP_HOST}`, publico);
    if (publico.startsWith('https:')) h['strict-transport-security'] = 'max-age=86400';
    res.writeHead(r.statusCode, h); r.pipe(res);
  });
  sal.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(sal);
}).listen(Number(process.env.PUERTA_PUERTO ?? 4420), process.env.PUERTA_HOST || '127.0.0.1', () => console.log('puerta del túnel lista'));
