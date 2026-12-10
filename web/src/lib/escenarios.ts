// Panel «Escenarios» (presupuesto y proyección del plan) y casos por muestra (server/api/casos.js).
import { avisarSesionVencida, cabecerasCsrf } from './sesion';
import type { Presupuesto, ProyeccionPlan } from './chat';
import type { Rol } from './types';

export interface ResumenCaso {
  inmuebles: number; personas: number; zonas: number; zonas_propuestas: number;
  criticos_antes: number; criticos_despues: number; reduccion_criticos_pct: number;
  personas_criticas_antes: number; personas_criticas_despues: number;
  vulnerables_criticos_antes: number; vulnerables_criticos_despues: number;
  costo_total_cop: number; reubicar: number; mitigar: number;
  por_amenaza: Record<string, number>; excluidos: number | null; confiabilidad_pct: number | null;
  primera_zona: { id_zona: string; nombre_zona: string } | null;
}
export interface Caso {
  id: string; nombre: string; base?: boolean; creado?: string; archivos?: string[]; tomados_de_la_muestra_base?: string[];
  zonas_propuestas?: { id_zona: string; nombre_zona: string; tipo_amenaza: string; viviendas: number; barrios: string[] }[];
  fuera_del_territorio?: boolean; advertencias?: string[]; resumen: ResumenCaso;
}
export interface ZonaCaso {
  id_zona: string; nombre_zona: string; tipo_amenaza: string; localidad: string; orden: number; medida_principal: string;
  inmuebles: number; personas: number; criticos: number; criticos_post: number;
  personas_vulnerables_criticas: number; personas_vulnerables_criticas_post: number; costo_total_cop: number; umbral_lluvia_mm_h: number | null; propuesta: boolean;
}
export interface DetalleCaso { caso: Caso; resumen: ResumenCaso; plan: ZonaCaso[]; zonas: GeoJSON.FeatureCollection }
export interface Escenarios {
  caso: { id: string; nombre: string }; costo_plan_cop: number;
  zonas: { id_zona: string; nombre_zona: string; tipo_amenaza: string; costo_total_cop: number }[];
  proyeccion: ProyeccionPlan | null;
  presupuesto?: Presupuesto; comparacion?: NonNullable<Presupuesto['comparacion']>;
  curva?: { monto_cop: number; criticos: number; vulnerables_criticos: number }[];
}

async function pedir<T>(ruta: string, rol: Rol, init: RequestInit = {}): Promise<T> {
  const metodo = init.method ?? 'GET';
  const r = await fetch(ruta, { ...init, credentials: 'same-origin', headers: { 'X-Rol': rol, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(metodo !== 'GET' ? cabecerasCsrf() : {}) } });
  if (r.status === 401) avisarSesionVencida();
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error ?? j?.mensaje ?? `HTTP ${r.status}`);
  return j as T;
}

export function leerEscenarios(rol: Rol, op: { monto?: number | null; criterio?: string; zona?: string; caso?: string }) {
  const q = new URLSearchParams();
  if (op.monto) q.set('monto', String(Math.round(op.monto)));
  if (op.criterio) q.set('criterio', op.criterio);
  if (op.zona) q.set('zona', op.zona);
  if (op.caso && op.caso !== 'muestra') q.set('caso', op.caso);
  return pedir<Escenarios>(`/api/escenarios?${q}`, rol);
}
export const listarCasos = (rol: Rol) => pedir<{ casos: Caso[] }>('/api/casos', rol).then((r) => r.casos);
export const leerCaso = (rol: Rol, id: string) => pedir<DetalleCaso>(`/api/casos/${encodeURIComponent(id)}`, rol);
export const borrarCaso = (rol: Rol, id: string) => pedir<{ borrado: string }>(`/api/casos/${encodeURIComponent(id)}`, rol, { method: 'DELETE' });

const aBase64 = (f: File) => new Promise<string>((ok, mal) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
  r.onerror = () => mal(r.error);
  r.readAsDataURL(f);
});
export async function subirCaso(rol: Rol, nombre: string, archivos: File[]) {
  const lista = await Promise.all(archivos.map(async (f) => ({ nombre: f.name, base64: await aBase64(f) })));
  return pedir<{ caso: Caso }>('/api/casos', rol, { method: 'POST', body: JSON.stringify({ nombre, archivos: lista }) }).then((r) => r.caso);
}
