// API pública de la landing (server/api/publico.js). Sin X-Rol: el servidor la trata como rol público.
// Ley 1581 de 2012: solo cifras por barrio o zona; nunca inmuebles, hogares ni coordenadas de vivienda.

export type NivelPublico = 'muy_alto' | 'alto' | 'medio' | 'bajo';
export type Amenaza = 'inundacion' | 'deslizamiento' | 'incendio_forestal';

export interface BarrioLista { nombre: string; localidad: string }

export interface ZonaPublica {
  id_zona: string; nombre_zona: string; tipo_amenaza: Amenaza; viviendas?: number; medida_principal: string;
  lluvia: { lluvia_mm_h: number | null; max_24h_mm_h?: number | null; umbral_mm_h: number; pct_umbral: number | null; en_alerta: boolean; estacion: string; accion: string | null } | null;
}

export interface Consejos { tipo_amenaza: Amenaza; antes: string[]; durante: string[]; despues: string[] }

export interface ResumenPublico {
  tipo: 'barrio' | 'zona';
  barrio?: string; id_zona?: string; nombre_zona?: string; barrios?: string[]; localidad: string;
  nivel: NivelPublico | null; nivel_texto: string | null;
  viviendas: number | null; personas: number | null; viviendas_alto_o_muy_alto: number | null;
  por_nivel: Record<NivelPublico, number> | null; desglose_suprimido: boolean;
  zonas: ZonaPublica[]; en_alerta: boolean; consejos: Consejos[];
  lluvia_fecha_hora: string | null; lluvia_hora_pico: string | null; linea_emergencias: string;
  lluvia_fuente?: FuenteLluvia | 'historico_reto' | null; fecha_demo?: string | null; lluvia_desactualizada?: boolean; lluvia_codigo?: 'CLIMA_SIN_DATOS';
  fuentes: { id: string; nombre: string; url: string }[]; nota: string;
}

/** De dónde sale la lluvia: una API en tiempo real o los datos de muestra en la fecha exacta de la demo. */
export type FuenteLluvia = 'open-meteo' | 'openweather' | 'muestra';
export const NOMBRE_FUENTE: Record<FuenteLluvia, string> = { 'open-meteo': 'Open-Meteo', openweather: 'OpenWeather', muestra: 'Datos de muestra' };

export type Exposicion = 'dentro_alta' | 'dentro_media' | 'cerca' | 'fuera';

/** Punto que la persona buscó (el cruce de su dirección, un lugar o un toque en el mapa). Nunca una vivienda de los datos. */
export interface PuntoBuscado { lon: number; lat: number; etiqueta: string; precision: 'cuadra' | 'cruce_cercano' | 'lugar' | 'punto' | 'gps'; metodo: string }

/** Qué tan expuesto está un punto a las zonas de amenaza, con la ficha pública de la zona si cae dentro o cerca. */
/** Entorno real del punto con datos abiertos de Barranquilla (POT, arroyos de la Alcaldía, plan comunitario). */
export interface EntornoAbierto {
  barrio: { nombre: string; localidad: string | null } | null; sector: string | null; suelo_urbano: boolean;
  arroyos: { nombre: string; estado: string; distancia_m: number }[];
  plan_comunitario: { barrio: string; fecha: string | null; punto_encuentro: string | null; ruta: string | null } | null;
  fuente: string;
}

export interface Evaluacion {
  exposicion: Exposicion; nivel: NivelPublico; nivel_texto: string; titulo: string; explicacion: string;
  entorno?: EntornoAbierto | null;
  zona: { id_zona: string; nombre_zona: string; tipo_amenaza: Amenaza; franja: 'alta' | 'media' | null; distancia_m: number } | null;
  cauce_m: number | null; barrio_cercano: BarrioLista | null; en_alerta: boolean;
  resumen_zona: ResumenPublico | null; consejos: Consejos[];
  lluvia_fecha_hora: string | null; lluvia_fuente: FuenteLluvia | null; fecha_demo: string | null; zonas_en_alerta: number;
  linea_emergencias: string; nota: string;
}

export interface LugarHallado { etiqueta: string; detalle: string; lon: number; lat: number }

export interface Ubicacion {
  estado: 'ubicada' | 'falta_cruce' | 'barrio' | 'elegir' | 'elegir_lugar' | 'sin_coincidencia' | 'no_entendida' | 'sin_servicio';
  direccion: string | null; candidatos: BarrioLista[]; lugares: LugarHallado[]; mensaje: string;
  punto?: PuntoBuscado; evaluacion?: Evaluacion;
}
export interface PuntoEvaluado { estado: 'ubicada'; punto: PuntoBuscado; evaluacion: Evaluacion }

export interface EstadoLluvia {
  fecha_hora: string | null; zonas_en_alerta: string[]; hora_pico: string | null; zonas_en_alerta_pico: string[];
  fuente?: FuenteLluvia | null; fecha_demo?: string | null; desactualizado?: boolean; codigo?: 'CLIMA_SIN_DATOS';
}

export interface Reporte { radicado: string; fecha: string; barrio: string; tipo_texto: string; estado: string; estado_texto: string }

export interface Inscripcion { inscrito: true; barrio: string; canal: string; contacto: string; mensaje: string; proveedor: { id: string; nombre: string }; referencia?: string | null; id_zona?: string | null; exposicion?: Exposicion }

// Sin conexión: cada consulta GET que respondió bien se guarda en este navegador (localStorage, solo datos públicos
// agregados por barrio o zona). Si la red falla, se devuelve la última copia y se avisa con el evento EVENTO_SIN_CONEXION.
const GUARDA = 'alertme-publico:';
export const EVENTO_SIN_CONEXION = 'alertme:sin-conexion';
export const MENSAJE_SIN_CONEXION = 'Sin conexión. Revise su internet e intente de nuevo.';

function guardar(ruta: string, j: unknown) {
  try { localStorage.setItem(GUARDA + ruta, JSON.stringify({ t: Date.now(), j })); } catch { /* sin espacio o sin almacenamiento */ }
}
function guardado<T>(ruta: string): { t: number; j: T } | null {
  try { return JSON.parse(localStorage.getItem(GUARDA + ruta) || 'null'); } catch { return null; }
}

async function pedir<T>(ruta: string, init?: RequestInit, { guardable = false } = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(ruta, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  } catch {
    const g = guardable ? guardado<T>(ruta) : null;
    if (g) {
      window.dispatchEvent(new CustomEvent(EVENTO_SIN_CONEXION, { detail: { fecha: g.t } }));
      return g.j;
    }
    throw new Error(MENSAJE_SIN_CONEXION);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  if (guardable) guardar(ruta, j);
  return j as T;
}
const leer = <T,>(ruta: string) => pedir<T>(ruta, undefined, { guardable: true });

const q = (o: Record<string, string | null | undefined>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][]).toString();

export const publico = {
  barrios: () => leer<BarrioLista[]>('/api/publico/barrios'),
  barrio: (nombre: string, fecha_hora?: string | null) => leer<ResumenPublico>(`/api/publico/barrio?${q({ nombre, fecha_hora })}`),
  zona: (id: string, fecha_hora?: string | null) => leer<ResumenPublico>(`/api/publico/zona?${q({ id, fecha_hora })}`),
  zonas: () => leer<GeoJSON.FeatureCollection>('/api/zonas'),
  /** POST para que la dirección no viaje en la URL. */
  ubicar: (texto: string) => pedir<Ubicacion>('/api/publico/direccion', { method: 'POST', body: JSON.stringify({ texto }) }),
  /** Evalúa un punto: un toque en el mapa, la ubicación del teléfono o un lugar elegido de la lista. */
  punto: (p: { lon: number; lat: number; origen: 'mapa' | 'gps' | 'lugar'; etiqueta?: string }) =>
    pedir<PuntoEvaluado>('/api/publico/punto', { method: 'POST', body: JSON.stringify(p) }),
  estado: () => leer<EstadoLluvia>('/api/publico/estado'),
  consejos: () => leer<{ consejos: Consejos[]; fuentes: ResumenPublico['fuentes'] }>('/api/publico/consejos'),
  nivelesZona: () => leer<{ id_zona: string; nivel: NivelPublico }[]>('/api/publico/zonas-nivel'),
  tiposReporte: () => leer<{ id: string; nombre: string }[]>('/api/publico/reportes/tipos'),
  reportar: (body: { barrio: string; tipo: string; descripcion: string }) =>
    pedir<Reporte>('/api/publico/reportes', { method: 'POST', body: JSON.stringify(body) }),
  estadoReporte: (radicado: string) => pedir<Reporte>(`/api/publico/reportes/${encodeURIComponent(radicado.trim())}`),
  inscribir: (body: { barrio?: string; punto?: { lon: number; lat: number; etiqueta: string }; canal: string; telefono: string; consentimiento: boolean }) =>
    pedir<Inscripcion>('/api/publico/alertas', { method: 'POST', body: JSON.stringify(body) }),
};

export const quitarTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Busca un barrio conocido dentro de una dirección escrita («Cra 5 # 3-20, Las Garzas»). */
export function barrioEnDireccion(texto: string, barrios: BarrioLista[]): BarrioLista | null {
  const t = quitarTildes(texto);
  return [...barrios].sort((a, b) => b.nombre.length - a.nombre.length).find((b) => t.includes(quitarTildes(b.nombre))) ?? null;
}
