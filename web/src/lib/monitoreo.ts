// Ciclo de monitoreo, búsqueda de predios por dirección y plan territorial (server/monitoreo).
import { avisarSesionVencida, cabecerasCsrf } from './sesion';
import type { Nivel, Rol } from './types';

export interface PasoCiclo { id: 'analizar' | 'medir' | 'alertar' | 'avisar'; nombre: string; resumen: string; datos: Record<string, unknown> }
export interface AvisoCiclo {
  id_zona: string; nombre_zona: string; nivel?: Nivel; estado: string; motivo: string | null; faltantes?: string[]; enviados?: number; mensaje?: string | null;
  resultados?: { canal: string; telefono: string | null; estado: string; motivo: string | null; proveedor: string | null; servicio: string | null }[];
}
export interface ZonaAlerta { id_zona: string; nombre_zona: string; tipo_amenaza: string; lluvia_mm_h: number | null; umbral: number | null; pct_umbral: number | null; fecha_hora: string | null;
  exposicion: { inmuebles: number; personas: number; criticos: number; altos: number; hogares: number; hogares_con_consentimiento: number; menores_5: number; adultos_mayores: number; personas_discapacidad: number } }
export interface Ciclo {
  corrido_en: string; ms: number; origen: string; por: string | null; modo: 'prueba' | 'real'; pasos: PasoCiclo[];
  mensajeria: { modo: string; numeros_prueba: number; canales: { id: string; nombre_proveedor: string; configurado: boolean; faltantes: string[]; aviso: string | null }[] };
}
export interface EstadoMonitoreo { activo: boolean; intervalo_min: number | null; ultimo: Ciclo | null }

export interface Predio { id_inmueble: string; direccion: string; barrio: string; localidad: string; id_zona: string; tipo_amenaza: string; nivel: Nivel; puntaje: number; medida: string; num_personas: number; num_hogares: number | null }
export interface BusquedaPredios { direccion: string | null; coincidencia: 'exacta' | 'cercana' | 'sin_coincidencia' | 'no_entendida'; mensaje: string | null; predios: Predio[] }

export interface AccionPlan { proceso: string; horizonte: string; responsable: string; accion: string; meta: string; indicador: string; costo_cop?: number }
export interface ZonaTerritorial {
  id_zona: string; nombre_zona: string; tipo_amenaza: string; barrios: string[]; prioridad: 'muy alta' | 'alta' | 'media' | 'baja'; escenario: string; acciones: AccionPlan[]; costo_total_cop: number;
  proyeccion: { emergencias_historicas: number; emergencias_por_anio: number; probabilidad_proximo_anio_pct: number; personas_afectadas_por_anio: number; personas_en_riesgo: number; viviendas_critico: number; viviendas_alto: number; viviendas_sin_visita: number; hogares: number; hogares_con_consentimiento: number;
    lluvia: { umbral_mm_h: number | null; max_mm_h: number | null; horas_sobre_umbral: number | null } };
}
export interface PlanTerritorial {
  resumen: string; nota: string; periodo_historico: { desde: number; hasta: number }; temporadas: { por_mes: { mes: string; eventos: number; pct: number }[]; meses_criticos: string[] };
  totales: { emergencias_esperadas_anio: number; personas_afectadas_anio: number; personas_en_riesgo: number; viviendas_sin_visita: number; hogares_por_inscribir: number; costo_total_cop: number };
  calendario: { cuando: string; que: string }[]; zonas: ZonaTerritorial[]; fuentes: { titulo: string; url?: string; ref?: string }[];
}

async function pedir<T>(ruta: string, rol: Rol, metodo = 'GET'): Promise<T> {
  const r = await fetch(ruta, { method: metodo, credentials: 'same-origin', headers: { 'X-Rol': rol, ...(metodo !== 'GET' ? cabecerasCsrf() : {}) } });
  if (r.status === 401) avisarSesionVencida();
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error ?? j?.mensaje ?? `HTTP ${r.status}`);
  return j as T;
}

export const leerMonitoreo = (rol: Rol) => pedir<EstadoMonitoreo>('/api/monitoreo', rol);
export const correrCiclo = (rol: Rol) => pedir<EstadoMonitoreo>('/api/monitoreo/ciclo', rol, 'POST');
export const buscarPredios = (rol: Rol, direccion: string) => pedir<BusquedaPredios>(`/api/predios?direccion=${encodeURIComponent(direccion)}`, rol);
export const leerPlanTerritorial = (rol: Rol) => pedir<PlanTerritorial>('/api/plan/territorial', rol);
