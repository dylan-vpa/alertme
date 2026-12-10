// Lo que deja la landing ciudadana (inscripciones y conteo de consultas) e integraciones en tiempo real.
// Solo Prevención (server/api/ciudadania.js). Los teléfonos llegan enmascarados; las consultas, como conteos anónimos.
import { avisarSesionVencida, cabecerasCsrf } from './sesion';

export interface Conteo { id: string; nombre: string; total: number }

export interface InscripcionCiudadana {
  telefono: string | null; barrio: string; canal: string; creado: string;
  id_zona: string | null; nombre_zona: string | null; exposicion: string | null; exposicion_texto: string;
  referencia: string | null; lon: number | null; lat: number | null;
}
export interface ResumenInscripciones {
  total: number; en_zona: number; con_ubicacion: number;
  por_canal: Conteo[]; por_barrio: Conteo[]; por_exposicion: Conteo[]; por_zona: Conteo[];
  inscripciones: InscripcionCiudadana[]; nota: string;
}
export interface ResumenConsultas {
  dias: number; total: number; hoy: number; en_zona: number; sin_ubicar: number;
  por_dia: { dia: string; total: number }[]; por_origen: Conteo[]; por_exposicion: Conteo[]; por_zona: Conteo[]; nota: string;
}

export interface Integracion {
  id: string; tipo: 'direcciones' | 'clima'; nombre: string; proveedor: string; que_hace: string; envia: string;
  licencia: string; url: string; fija: boolean; nota?: string;
  encendida: boolean; activa: boolean; estado: 'apagada' | 'falta_llave' | 'activa'; falta: string[];
  variables: { nombre: string; configurada: boolean; obligatoria: boolean }[];
}
export interface EstadoIntegraciones {
  integraciones: Integracion[];
  datos: { modo: 'tiempo_real' | 'muestra'; fecha_demo: string; desde: string; hasta: string; hora_pico: string | null; nota: string };
}
export interface PruebaIntegracion { id: string; ok: boolean; ms: number; detalle: string }

async function pedir<T>(ruta: string, body?: unknown): Promise<T> {
  const r = await fetch(ruta, {
    ...(body !== undefined ? { method: 'POST', body: JSON.stringify(body) } : {}),
    headers: { 'X-Rol': 'funcionario', ...(body !== undefined ? { 'Content-Type': 'application/json', ...cabecerasCsrf() } : {}) },
  });
  if (r.status === 401) avisarSesionVencida();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `No se pudo completar la acción (HTTP ${r.status}).`);
  return j as T;
}

export interface ReporteCiudadano {
  radicado: string; fecha: string; barrio: string; tipo: string; tipo_texto: string; descripcion: string;
  estado_texto: string; origen?: string; fotoId?: string;
  verificacion?: { estado: 'verificado' | 'dudoso' | 'sin_verificar'; resumen: string; motivos: string[] };
}

export const ciudadania = {
  reportes: () => pedir<ReporteCiudadano[]>('/api/reportes'),
  inscripciones: () => pedir<ResumenInscripciones>('/api/ciudadania/inscripciones'),
  consultas: (dias = 30) => pedir<ResumenConsultas>(`/api/ciudadania/consultas?dias=${dias}`),
  integraciones: () => pedir<EstadoIntegraciones>('/api/integraciones'),
  cambiar: (id: string, activa: boolean) => pedir<EstadoIntegraciones>(`/api/integraciones/${encodeURIComponent(id)}`, { activa }),
  fechaDemo: (fecha_hora: string) => pedir<EstadoIntegraciones>('/api/integraciones/fecha-demo', { fecha_hora }),
  probar: (id: string) => pedir<PruebaIntegracion>(`/api/integraciones/${encodeURIComponent(id)}/probar`, {}),
};
