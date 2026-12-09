// Tipos de la pestaña «Agente» (espejo de server/agente). Viven aquí para no tocar lib/types.ts.
export type TipoPaso = 'calcular_riesgo' | 'filtrar_zonas' | 'priorizar_viviendas' | 'redactar' | 'aprobacion' | 'enviar';
export type TipoDisparador = 'pronostico' | 'lluvia_observada' | 'horario' | 'manual';
export type CanalFlujo = 'whatsapp' | 'sms' | 'llamada' | 'app_interna';
export type ModoUmbral = 'por_zona' | 'global' | 'ninguno';

export interface Paso { tipo: TipoPaso; activo: boolean; config: { orden?: string; motivos?: string[]; usar_ia?: boolean } }

export interface Flujo {
  id: string; nombre: string; descripcion: string; tipo: 'interno' | 'aviso_hogares'; activo: boolean; origen?: string;
  disparador: { tipo: TipoDisparador; hora: string | null };
  condiciones: {
    umbral: { modo: ModoUmbral; global_mm_h: number | null; por_zona: Record<string, number> };
    probabilidad_min_pct: number | null; niveles: string[]; amenazas: string[];
  };
  pasos: Paso[];
  destinatarios: { internos: string[]; hogares: { solo_con_consentimiento: true } | null };
  canales: CanalFlujo[];
  plantillas: Partial<Record<CanalFlujo, string>>;
  version: number; actualizado: string; actualizado_por: string;
}

export interface ResumenFlujo {
  id: string; nombre: string; descripcion: string; tipo: Flujo['tipo']; activo: boolean; version: number;
  actualizado: string; actualizado_por: string; disparador: TipoDisparador; canales: CanalFlujo[]; pasos: number; aprobacion_humana: boolean;
}

export interface Catalogo {
  disparadores: Record<TipoDisparador, { nombre: string; descripcion: string }>;
  pasos: Record<TipoPaso, { nombre: string; descripcion: string }>;
  orden_pasos: TipoPaso[];
  niveles: string[]; amenazas: string[];
  roles_internos: Record<string, string>;
  ordenes: Record<string, string>;
  motivos_visita: Record<string, string>;
  canales: Record<CanalFlujo, { id: CanalFlujo; nombre: string; max: number; hogares: boolean; nota?: string }>;
  variables: Record<string, string>;
  linea_emergencia: string;
}

export interface ListaFlujos {
  flujos: ResumenFlujo[]; catalogo: Catalogo;
  ejemplo: { interno: Record<string, string>; hogares: Record<string, string>; zona: string } | null;
}

export interface Version { version: number; fecha: string; usuario: string; rol: string; cambios: string[]; flujo: Flujo }

export interface MensajePrevio { canal: CanalFlujo; nombre: string; max: number; caracteres: number; excede: boolean; texto: string; segmentos?: number }

export interface ResultadoPrueba {
  simulacion: true; enviado: false;
  flujo: { id: string; nombre: string; version: number | null; activo: boolean };
  escenario: { disparador: string; fecha_hora: string | null; nota: string };
  zonas: { id_zona: string; nombre_zona: string; tipo_amenaza: string; lluvia_mm_h: number | null; estacion: string | null; umbral_mm_h: number | null; pct_umbral: number | null; dispara: boolean }[];
  zonas_disparadas: number; viviendas: number;
  prioridad: { id_inmueble: string; barrio: string; id_zona: string; nivel: string; puntaje: number; personas_vulnerables: number; motivos: string[] }[];
  hogares: null | {
    en_zonas: number; con_consentimiento: number; reciben: number; por_canal: Partial<Record<CanalFlujo, number>>;
    sin_consentimiento: number; sin_canal_digital: number; canal_fuera_del_flujo: number; con_personas_vulnerables: number;
  };
  destinatarios_internos: { id: string; nombre: string }[];
  mensajes: MensajePrevio[];
  requiere_aprobacion: boolean;
  pasos: { tipo: TipoPaso; nombre: string; activo: boolean; resultado: string }[];
  nota: string;
}

export interface AjustesAgente { tono: 'formal' | 'cercano'; citar_fuentes: boolean; max_viviendas: number; version?: number; actualizado?: string; actualizado_por?: string }

export interface EntradaBitacora { fecha: string; usuario: string; rol: string; accion: string; id: string; version: number; cambios: string[] }
