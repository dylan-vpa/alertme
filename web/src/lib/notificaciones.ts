import { avisarSesionVencida, cabecerasCsrf } from './sesion';
import type { ModoAviso, Nivel } from './types';

export type EstadoDestino = 'pendiente' | 'en_cola' | 'aceptado' | 'enviado' | 'entregado' | 'completado' | 'rechazado' | 'error';

export interface Aviso {
  id: string;
  nombre_zona: string;
  /** null en las campañas por barrio (tipo «campana»). */
  nivel: Nivel | null;
  tipo?: 'campana';
  barrios?: string[];
  modo: ModoAviso;
  destinatarios: number;
  estado: 'borrador' | 'vencido' | 'procesando' | 'seguimiento' | 'finalizado' | 'cancelado' | 'interrumpido';
  creado_en: string;
  aprobado_por?: string;
  resultados?: { canal: string | null; telefono: string | null; estado: EstadoDestino; motivo?: string; proveedor?: string; prueba?: boolean }[];
}

export interface Borrador extends Aviso {
  numeros_prueba: number;
  intentos: number;
  limite: number;
  vista_previa: { canal: string; nombre: string; mensaje: string; hogares: number; proveedor: string; configuracion: string | null }[];
  requiere_sesion: boolean;
  requiere_confirmacion: boolean;
}

export interface RegistroAvisos {
  avisos: Aviso[];
  sms_entrantes: { recibido: string; telefono: string }[];
}

/** Error de la API. Si falta configurar la mensajería trae `codigo: 'MENSAJERIA_SIN_CONFIGURAR'` y las variables que faltan. */
export class ErrorAviso extends Error {
  constructor(mensaje: string, readonly codigo?: string, readonly faltantes: string[] = []) { super(mensaje); }
}

async function pedir<T>(ruta = '', metodo = 'GET', cuerpo?: object): Promise<T> {
  const r = await fetch(`/api/notificaciones${ruta}`, {
    method: metodo,
    credentials: 'same-origin',
    headers: {
      'X-Rol': 'funcionario',
      ...cabecerasCsrf(),
      ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
    },
    body: cuerpo && JSON.stringify(cuerpo),
  });
  const json = await r.json().catch(() => null);
  if (r.status === 401 && json?.sesion_vencida) avisarSesionVencida();
  if (!r.ok || !json) {
    throw new ErrorAviso(json?.error || 'No se pudo completar la operación. Consulte la bitácora antes de volver a intentar.',
      json?.codigo, Array.isArray(json?.faltantes) ? json.faltantes : []);
  }
  return json;
}

export const notificaciones = {
  borrador: (id_zona: string, nivel: Nivel) => pedir<Borrador>('/borrador', 'POST', { id_zona, nivel }),
  aprobar: (id: string) => pedir<Aviso>(`/${encodeURIComponent(id)}/aprobar`, 'POST'),
  cancelar: (id: string) => pedir<Aviso>(`/${encodeURIComponent(id)}/cancelar`, 'POST'),
  bitacora: () => pedir<RegistroAvisos>(),
};
