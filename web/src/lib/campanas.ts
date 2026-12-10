// Campañas con plantillas (SMS, WhatsApp, llamada), alerta temprana urgente y consola del agente ciudadano. Solo Prevención.
import { avisarSesionVencida, cabecerasCsrf } from './sesion';
import { ErrorAviso, type Aviso } from './notificaciones';

export type CanalCampana = 'sms' | 'whatsapp' | 'llamada';
export const CANALES_CAMPANA: CanalCampana[] = ['sms', 'whatsapp', 'llamada'];
export const NOMBRE_CANAL: Record<CanalCampana, string> = { sms: 'SMS', whatsapp: 'WhatsApp', llamada: 'Llamada' };

export interface Plantilla {
  id: string;
  nombre: string;
  tipo: 'prevencion' | 'alerta';
  descripcion: string;
  textos: Partial<Record<CanalCampana, string>>;
  urgente?: boolean;
  fabrica: boolean;
  editada?: boolean;
}
export interface ListaPlantillas {
  plantillas: Plantilla[];
  tipos: Record<string, string>;
  variables: Record<string, string>;
  max: Record<CanalCampana, number>;
}
export interface Audiencia {
  barrios: string[];
  canales: { canal: CanalCampana; nombre: string; inscritos: number; hogares: number }[];
  hogares_sin_canal: number;
}
export interface PropuestaUrgente {
  disponible: boolean;
  motivo?: string;
  mensaje?: string;
  zonas: { id_zona: string; nombre_zona: string; lluvia_mm_h: number | null; max_24h_mm_h: number | null; umbral_mm_h: number | null }[];
  barrios: string[];
  actualizado_en?: string | null;
  desactualizado?: boolean;
}
export interface BorradorCampana extends Aviso {
  tipo: 'campana';
  plantilla: { id: string; nombre: string; tipo: string; urgente: boolean };
  barrios: string[];
  canales: CanalCampana[];
  numeros_prueba: number;
  inscritos: number;
  hogares: number;
  intentos: number;
  rechazados: number;
  vence_en: string;
  vista_previa: { canal: CanalCampana; nombre: string; mensaje: string; ejemplo_barrio: string; caracteres: number; max: number; proveedor: string; configuracion: string | null }[];
  requiere_sesion: boolean;
  requiere_confirmacion: boolean;
}
export interface RespuestaAgente {
  canal: CanalCampana;
  texto: string;
  intencion: string;
  origen: 'reglas' | 'fabric' | 'qvac_local';
  barrio?: string;
  ms: number;
  caracteres?: number;
  voz?: { disponible: boolean; motivo: string | null };
}

async function pedir<T>(ruta: string, metodo = 'GET', cuerpo?: object): Promise<T> {
  const r = await fetch(ruta, {
    method: metodo,
    credentials: 'same-origin',
    headers: { 'X-Rol': 'funcionario', ...(metodo !== 'GET' ? cabecerasCsrf() : {}), ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
    body: cuerpo && JSON.stringify(cuerpo),
  });
  const json = await r.json().catch(() => null);
  if (r.status === 401 && json?.sesion_vencida) avisarSesionVencida();
  if (!r.ok || !json) throw new ErrorAviso(json?.error || `No se pudo completar (HTTP ${r.status}).`, json?.codigo, Array.isArray(json?.faltantes) ? json.faltantes : []);
  return json as T;
}

const id = (x: string) => encodeURIComponent(x);
export const campanas = {
  plantillas: () => pedir<ListaPlantillas>('/api/campanas/plantillas'),
  crear: (p: Pick<Plantilla, 'nombre' | 'tipo' | 'descripcion' | 'textos' | 'urgente'>) => pedir<Plantilla>('/api/campanas/plantillas', 'POST', p),
  guardar: (p: Plantilla) => pedir<Plantilla>(`/api/campanas/plantillas/${id(p.id)}`, 'PUT', { nombre: p.nombre, tipo: p.tipo, descripcion: p.descripcion, textos: p.textos, urgente: !!p.urgente }),
  borrar: (pid: string) => pedir<{ borrada?: string; restaurada?: Plantilla }>(`/api/campanas/plantillas/${id(pid)}`, 'DELETE'),
  audiencia: (barrios: string[], canales: CanalCampana[]) => pedir<Audiencia>('/api/campanas/audiencia', 'POST', { barrios, canales }),
  urgente: () => pedir<PropuestaUrgente>('/api/campanas/alerta-urgente'),
  borrador: (plantilla: string, barrios: string[], canales: CanalCampana[]) => pedir<BorradorCampana>('/api/campanas/borrador', 'POST', { plantilla, barrios, canales }),
  aprobar: (cid: string) => pedir<BorradorCampana>(`/api/campanas/${id(cid)}/aprobar`, 'POST'),
  cancelar: (cid: string) => pedir<Aviso>(`/api/notificaciones/${id(cid)}/cancelar`, 'POST'),
  barrios: () => fetch('/api/publico/barrios').then((r) => r.json() as Promise<{ nombre: string; localidad: string }[]>),
  probar: (b: { canal: CanalCampana; texto?: string; digito?: string; barrio?: string }) => pedir<RespuestaAgente>('/api/canales/agente/probar', 'POST', b),
};
