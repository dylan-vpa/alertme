// Llamadas a /api/agente (solo Prevención). Sin respaldo de mocks: son lecturas y escrituras de configuración.
import type { Rol } from '@/lib/types';
import { avisarSesionVencida, cabecerasCsrf } from '@/lib/sesion';
import type { AjustesAgente, Conexiones, Ejecucion, EntradaBitacora, Flujo, ListaFlujos, ResultadoPrueba, SalidaEjecutar, Version } from './tipos';

/** Error con la lista de problemas que devolvió la validación del servidor. */
export class ErrorFlujo extends Error {
  constructor(mensaje: string, public errores: string[] = [], public status = 0) { super(mensaje); }
}

async function pedir<T>(ruta: string, rol: Rol, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(ruta, {
    method: init?.method ?? 'GET',
    headers: { 'X-Rol': rol, ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(init?.method ? cabecerasCsrf() : {}) },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (r.status === 401) avisarSesionVencida();
  const j = (await r.json().catch(() => ({}))) as { error?: string; errores?: string[] };
  if (!r.ok) throw new ErrorFlujo(j.error ?? `No se pudo completar (HTTP ${r.status}).`, j.errores ?? [], r.status);
  return j as T;
}

const sinMeta = ({ version: _v, actualizado: _a, actualizado_por: _p, ...f }: Flujo) => f; // eslint-disable-line @typescript-eslint/no-unused-vars

export const apiAgente = {
  listar: (rol: Rol) => pedir<ListaFlujos>('/api/agente/flujos', rol),
  flujo: (rol: Rol, id: string) => pedir<Flujo>(`/api/agente/flujos/${encodeURIComponent(id)}`, rol),
  guardar: (rol: Rol, f: Flujo) => pedir<{ flujo: Flujo; cambios: string[] }>(`/api/agente/flujos/${encodeURIComponent(f.id)}`, rol, { method: 'PUT', body: { ...sinMeta(f), version: f.version } }),
  activar: (rol: Rol, id: string, activo: boolean, version: number) => pedir<{ flujo: Flujo; cambios: string[] }>(`/api/agente/flujos/${encodeURIComponent(id)}`, rol, { method: 'PUT', body: { activo, version } }),
  /** Vista previa con el clima real del momento. No envía ni guarda. */
  vistaPrevia: (rol: Rol, f: Flujo) => pedir<ResultadoPrueba>(`/api/agente/flujos/${encodeURIComponent(f.id)}/vista-previa`, rol, { method: 'POST', body: { flujo: f } }),
  /** Corre el flujo guardado de verdad: deja el borrador en la bandeja (o publica si no lleva aprobación). */
  ejecutar: (rol: Rol, id: string) => pedir<SalidaEjecutar>(`/api/agente/flujos/${encodeURIComponent(id)}/ejecutar`, rol, { method: 'POST', body: {} }),
  ejecuciones: (rol: Rol) => pedir<{ ejecuciones: Ejecucion[] }>('/api/agente/ejecuciones?limite=30', rol),
  aprobar: (rol: Rol, id: string) => pedir<Ejecucion>(`/api/agente/ejecuciones/${encodeURIComponent(id)}/aprobar`, rol, { method: 'POST', body: {} }),
  descartar: (rol: Rol, id: string) => pedir<Ejecucion>(`/api/agente/ejecuciones/${encodeURIComponent(id)}/cancelar`, rol, { method: 'POST', body: {} }),
  conexiones: (rol: Rol) => pedir<Conexiones>('/api/agente/conexiones', rol),
  historial: (rol: Rol, id: string) => pedir<{ versiones: Version[] }>(`/api/agente/flujos/${encodeURIComponent(id)}/historial`, rol),
  restaurar: (rol: Rol, id: string, version: number) => pedir<{ flujo: Flujo; cambios: string[] }>(`/api/agente/flujos/${encodeURIComponent(id)}/restaurar`, rol, { method: 'POST', body: { version } }),
  bitacora: (rol: Rol) => pedir<{ bitacora: EntradaBitacora[] }>('/api/agente/bitacora?limite=20', rol),
  ajustes: (rol: Rol) => pedir<AjustesAgente>('/api/agente/ajustes', rol),
  guardarAjustes: (rol: Rol, a: Pick<AjustesAgente, 'tono' | 'citar_fuentes' | 'max_viviendas'>) => pedir<AjustesAgente>('/api/agente/ajustes', rol, { method: 'PUT', body: a }),
  modeloLocal: () => fetch('/api/estado').then((r) => r.json() as Promise<{ modelos?: { llm?: string; motor?: string }; ia?: { llm?: string } }>),
};

/* Etiquetas en lenguaje de funcionario. */
export const NIVEL_TXT: Record<string, string> = { critico: 'Crítico', alto: 'Alto', medio: 'Medio', bajo: 'Bajo' };
export const AMENAZA_TXT: Record<string, string> = { inundacion: 'Inundación', deslizamiento: 'Deslizamiento', incendio_forestal: 'Incendio forestal' };
export const fechaCorta = (iso?: string) => (iso ? new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const dec = (v: number | null | undefined) => (v == null ? '—' : String(Math.round(v * 10) / 10).replace('.', ','));

/** Mismo texto que saldría por el canal (server/agente/catalogo.js → textoEnCanal). */
export function textoEnCanal(canal: string, texto: string) {
  const t = texto.replace(/\s+/g, ' ').trim();
  if (canal === 'sms') return t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[«»“”]/g, '"');
  if (canal === 'llamada') return `Mensaje de la Alcaldía. ${t.replace(/\b123\b/g, 'uno, dos, tres')}`;
  return t;
}
export const rellenar = (t: string, vars: Record<string, string>) => t.replace(/\{([^{}]*)\}/g, (m, k: string) => (k in vars ? vars[k] : m));
export const segmentosSms = (n: number) => (n <= 160 ? 1 : Math.ceil(n / 153));
