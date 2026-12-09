import { request as pwRequest, type APIRequestContext } from '@playwright/test';

export type Rol = 'funcionario' | 'campo' | 'publico';
export const H = (rol: Rol) => ({ 'X-Rol': rol });

/** Preguntas sugeridas del chat, tal como aparecen en la interfaz (web/src/components/chat/VistaChat.tsx). */
export const PREGUNTAS = {
  inundacion: 'Muéstrame las zonas de inundación',
  inmueble: '¿Por qué INM-00352 es crítico?',
  sanIsidro: 'Plan para San Isidro',
  meta: '¿Cómo vamos con la meta?',
  lluvia47: '¿Qué pasa si llueve 47 mm?',
  desborde: '¿Hasta dónde llega si se desborda San Isidro?',
} as const;

/** Lee un cuerpo NDJSON (rutas /api/ia/*). */
export function ndjson(texto: string) {
  return texto.split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

/** Partes del stream UI del AI SDK (SSE: líneas `data: {...}`) de POST /api/chat. */
export function partesSSE(texto: string) {
  return texto.split('\n').filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]').map((l) => JSON.parse(l.slice(6)));
}

export async function chat(request: APIRequestContext, rol: Rol, texto: string) {
  const r = await request.post('/api/chat', {
    headers: H(rol),
    data: { messages: [{ id: 'u1', role: 'user', parts: [{ type: 'text', text: texto }] }] },
    timeout: 240_000,
  });
  const cuerpo = await r.text();
  const partes = r.ok() ? partesSSE(cuerpo) : [];
  const de = (tipo: string) => partes.filter((p) => p.type === tipo);
  return {
    status: r.status(), cuerpo, partes,
    accion: de('data-accion')[0]?.data,
    tarjeta: de('data-tarjeta')[0]?.data,
    fuentes: de('data-fuentes')[0]?.data,
    texto: de('text-delta').map((p) => p.delta).join(''),
    inicio: de('start')[0]?.messageMetadata,
    fin: de('finish')[0]?.messageMetadata,
  };
}

/** Busca identificadores de inmueble, de hogar o teléfonos en cualquier texto. */
export const RE_PRIVADO = /INM-\d{3,5}|HOG-\d+|id_hogar|telefono/i;

// ---------------- Login (server/auth) ----------------
// Admin inicial de prueba: lo crea el servidor de la suite desde ADMIN_USUARIO/ADMIN_CLAVE (playwright.config.ts),
// en una base de usuarios temporal propia de cada corrida. Valores ficticios, solo para estas pruebas.
export const ADMIN = { usuario: 'qa-admin', temporal: 'clave-temporal-e2e-0001', clave: 'clave-admin-e2e-0002' };
export const CON_LOGIN = !process.env.TP_URL; // contra un servidor ajeno no se conocen las claves

export interface Sesion { ctx: APIRequestContext; csrf: string; yo: any }

/** Abre un contexto con cookie de sesión. Devuelve null si la clave no sirve (401). */
export async function entrar(base: string, usuario: string, clave: string): Promise<Sesion | null> {
  const ctx = await pwRequest.newContext({ baseURL: base });
  const r = await ctx.post('/api/auth/login', { data: { usuario, clave } });
  if (r.status() === 401) { await ctx.dispose(); return null; }
  if (!r.ok()) throw new Error(`login ${usuario}: ${r.status()} ${await r.text()}`);
  const yo = await r.json();
  return { ctx, csrf: yo.csrf, yo };
}

/** Cambia la clave (temporal → propia) con el token CSRF de la sesión. */
export async function cambiarClave(s: Sesion, actual: string, nueva: string) {
  return s.ctx.post('/api/auth/clave', { headers: { 'X-CSRF': s.csrf }, data: { actual, nueva } });
}

/** Sesión del admin de prueba lista para administrar. Idempotente entre workers: si la clave temporal ya se cambió, entra con la nueva. */
export async function sesionAdmin(base: string): Promise<Sesion> {
  for (let i = 0; i < 3; i++) {
    const s = await entrar(base, ADMIN.usuario, ADMIN.clave);
    if (s) return s;
    const t = await entrar(base, ADMIN.usuario, ADMIN.temporal);
    if (t) { await cambiarClave(t, ADMIN.temporal, ADMIN.clave); await t.ctx.dispose(); }
  }
  throw new Error('No se pudo abrir sesión como admin de prueba');
}

/** Crea un usuario con clave temporal (rol admin | prevencion | campo) desde la sesión del admin. */
export async function crearUsuario(admin: Sesion, rol: 'admin' | 'prevencion' | 'campo', prefijo = 'qa') {
  const usuario = `${prefijo}-${rol}-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const r = await admin.ctx.post('/api/usuarios', { headers: { 'X-CSRF': admin.csrf }, data: { usuario, nombre: `Prueba ${rol}`, rol } });
  if (r.status() !== 201) throw new Error(`crear ${usuario}: ${r.status()} ${await r.text()}`);
  const b = await r.json();
  return { usuario, id: b.usuario.id as string, temporal: b.clave_temporal as string };
}

/** Token ficticio de QVAC Fabric que recibe el servidor de la suite: nunca debe aparecer en una respuesta. */
export const FABRIC_TOKEN = 'token-fabric-ficticio-e2e-7731';
