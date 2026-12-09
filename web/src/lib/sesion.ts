// Sesión y administración de usuarios (server/auth). La cookie de sesión es httpOnly: el navegador la envía sola.
// Las mutaciones llevan la cabecera X-CSRF con el valor de la cookie `tp_csrf` (legible, no es secreta por sí sola).
import { useCallback, useEffect, useState } from 'react';
import type { Rol } from './types';

export type RolUsuario = 'admin' | 'prevencion' | 'campo';
export interface Usuario {
  id: number; usuario: string; nombre: string; rol: RolUsuario; activo: boolean; debe_cambiar: boolean;
  creado_en: string; actualizado_en: string; ultimo_ingreso: string | null;
}
export interface Sesion { autenticado: boolean; usuario: Usuario | null; rol: Rol; demo: boolean; admin: boolean; debe_cambiar: boolean }
export interface EntradaAuditoria { id: number; fecha: string; actor: string | null; accion: string; objetivo: string | null; detalle: Record<string, unknown> | null; ip: string | null }

export const ROL_USUARIO: Record<RolUsuario, { nombre: string; detalle: string }> = {
  admin: { nombre: 'Administración', detalle: 'Prevención + gestión de usuarios' },
  prevencion: { nombre: 'Prevención', detalle: 'Planea zonas, medidas y orden' },
  campo: { nombre: 'Campo', detalle: 'Programa y registra visitas' },
};

export const RUTA_LOGIN = '/app/login';

export function csrf(): string {
  const m = document.cookie.match(/(?:^|;\s*)tp_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}
/** Cabeceras para POST/PATCH: el token CSRF de la sesión, si hay sesión. */
export const cabecerasCsrf = (): Record<string, string> => { const t = csrf(); return t ? { 'X-CSRF': t } : {}; };

/** El servidor respondió 401: la sesión venció o la cerró el admin. La app escucha este evento. */
export const EVENTO_SESION_VENCIDA = 'tp:sesion-vencida';
export function avisarSesionVencida() { window.dispatchEvent(new Event(EVENTO_SESION_VENCIDA)); }

async function pedir<T>(ruta: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(ruta, {
    ...init, credentials: 'same-origin',
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.method && init.method !== 'GET' ? cabecerasCsrf() : {}), ...init.headers },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error((j as { error?: string }).error ?? `HTTP ${r.status}`) as Error & { status: number };
    e.status = r.status;
    throw e;
  }
  return j as T;
}
const post = <T,>(ruta: string, body?: unknown, method = 'POST') => pedir<T>(ruta, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export const auth = {
  yo: () => pedir<Sesion>('/api/auth/yo'),
  login: (usuario: string, clave: string) => post<Sesion>('/api/auth/login', { usuario, clave }),
  logout: () => post<{ ok: boolean }>('/api/auth/logout'),
  cambiarClave: (actual: string, nueva: string) => post<Sesion>('/api/auth/clave', { actual, nueva }),
  usuarios: () => pedir<Usuario[]>('/api/usuarios'),
  crear: (u: { usuario: string; nombre: string; rol: RolUsuario }) => post<{ usuario: Usuario; clave_temporal: string }>('/api/usuarios', u),
  editar: (id: number, c: Partial<Pick<Usuario, 'nombre' | 'rol' | 'activo'>>) => post<Usuario>(`/api/usuarios/${id}`, c, 'PATCH'),
  resetear: (id: number) => post<{ usuario: Usuario; clave_temporal: string }>(`/api/usuarios/${id}/reset`),
  auditoria: () => pedir<EntradaAuditoria[]>('/api/auditoria?n=200'),
};

const SIN_SESION: Sesion = { autenticado: false, usuario: null, rol: 'publico', demo: false, admin: false, debe_cambiar: false };

/** Sesión actual. `null` mientras carga. */
export function useSesion() {
  const [sesion, setSesion] = useState<Sesion | null>(null);
  // Sin API (demo con mocks), el selector de rol queda como antes: modo demo.
  const recargar = useCallback(() => auth.yo().then(setSesion, (e: Error & { status?: number }) => setSesion({ ...SIN_SESION, demo: e.status == null || e.status >= 500 })), []);
  useEffect(() => { recargar(); }, [recargar]);
  return { sesion, setSesion, recargar };
}
