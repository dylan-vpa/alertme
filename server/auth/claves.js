// Contraseñas y tokens sin dependencias: scrypt de node:crypto con sal por usuario.
import crypto from 'node:crypto';

const N = 16384, R = 8, P = 1, LARGO = 64;
export const CLAVE_MIN = 10;

const scrypt = (clave, sal, n = N, r = R, p = P) => new Promise((ok, mal) =>
  crypto.scrypt(String(clave).normalize('NFKC'), sal, LARGO, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? mal(e) : ok(k))));

/** Hash con formato `scrypt$N$r$p$sal$hash` (base64). */
export async function hashClave(clave) {
  const sal = crypto.randomBytes(16);
  const k = await scrypt(clave, sal);
  return ['scrypt', N, R, P, sal.toString('base64'), k.toString('base64')].join('$');
}

// Hash de relleno: si el usuario no existe se verifica igual, para no revelar qué usuarios existen por el tiempo de respuesta.
const RELLENO = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(LARGO).toString('base64');

export async function verificarClave(clave, guardado) {
  const [alg, n, r, p, sal, hash] = String(guardado || RELLENO).split('$');
  if (alg !== 'scrypt' || !sal || !hash) return false;
  const esperado = Buffer.from(hash, 'base64');
  const k = await scrypt(clave, Buffer.from(sal, 'base64'), Number(n), Number(r), Number(p));
  return guardado != null && k.length === esperado.length && crypto.timingSafeEqual(k, esperado);
}

export function validarClaveNueva(clave) {
  const c = String(clave ?? '');
  if (c.length < CLAVE_MIN) return `La contraseña debe tener al menos ${CLAVE_MIN} caracteres.`;
  if (c.length > 200) return 'La contraseña es demasiado larga.';
  return null;
}

export const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Clave temporal legible (para resetear): 4 grupos de 4, sin caracteres ambiguos. */
export function claveTemporal() {
  const abc = 'abcdefghjkmnpqrstuvwxyzACDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(16);
  const s = [...b].map((x) => abc[x % abc.length]).join('');
  return s.match(/.{4}/g).join('-');
}
