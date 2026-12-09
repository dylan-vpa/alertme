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

export interface EstadoCanal { listo: boolean; proveedor?: string | null; problema?: string; modo?: string }

export interface ZonaEvaluada {
  id_zona: string; nombre_zona: string; tipo_amenaza: string; lluvia_mm_h: number | null; probabilidad_pct: number | null;
  hora_pico: string | null; umbral_mm_h: number | null; pct_umbral: number | null; dispara: boolean;
}

export interface ResumenHogares {
  en_zonas: number; con_consentimiento: number; recibirian: number; por_canal: Partial<Record<CanalFlujo, number>>;
  sin_consentimiento: number; sin_canal_digital: number; canal_fuera_del_flujo: number; sin_telefono_verificado: number; con_personas_vulnerables: number;
}

export interface Escenario {
  disparador: string; nota: string;
  clima: { fuente: string; actualizado_en: string; desactualizado: boolean } | null;
}

/** «Vista previa (no envía)»: qué pasaría ahora mismo con el clima real y los datos del territorio. */
export interface ResultadoPrueba {
  vista_previa: true; enviado: false; listo: boolean; problemas: string[];
  flujo: { id: string; nombre: string; version: number | null; activo: boolean; tipo: Flujo['tipo'] };
  escenario: Escenario;
  canales: Partial<Record<CanalFlujo, EstadoCanal>>;
  zonas: ZonaEvaluada[];
  zonas_disparadas: number; viviendas: number;
  prioridad: { id_inmueble: string; barrio: string; id_zona: string; nivel: string; puntaje: number; personas_vulnerables: number; motivos: string[] }[];
  hogares: ResumenHogares | null;
  destinatarios_internos: { id: string; nombre: string }[];
  mensajes: MensajePrevio[];
  requiere_aprobacion: boolean;
  pasos: { tipo: TipoPaso; nombre: string; activo: boolean; resultado: string }[];
  nota: string;
}

export type EstadoEjecucion = 'esperando_aprobacion' | 'enviando' | 'finalizada' | 'cancelada' | 'vencida';

export interface ResultadoEnvio { tipo: 'hogar' | 'equipo'; canal: CanalFlujo; estado: 'enviado' | 'publicado' | 'no_enviado' | 'error'; motivo?: string; id_hogar?: string; id_zona?: string; destino?: string }

export interface Ejecucion {
  id: string; flujo: { id: string; nombre: string; version: number; tipo: Flujo['tipo'] }; origen: 'manual' | 'automatico';
  creado_en: string; creado_por: string; vence_en: string; estado: EstadoEjecucion;
  zonas: string[]; zonas_detalle: ZonaEvaluada[]; escenario: Escenario;
  destinatarios: number; hogares: ResumenHogares | null; mensajes: MensajePrevio[]; problemas: string[];
  aprobado_por?: string; aprobado_en?: string; cancelado_por?: string; cancelado_en?: string; enviado_en?: string;
  resultados?: ResultadoEnvio[]; resumen?: Partial<Record<ResultadoEnvio['estado'], number>>;
}

export type SalidaEjecutar = { creada: true; ejecucion: Ejecucion } | { creada: false; motivo: string; problemas?: string[] };

export interface Conexiones {
  clima: { listo: true; fuente: string; actualizado_en: string; desactualizado: boolean; zonas: number } | { listo: false; problema: string };
  canales: Record<CanalFlujo, EstadoCanal>;
  motor: { activo: boolean; intervalo_min: number | null; ultima_revision: string | null; problema: string | null };
}

export interface AjustesAgente { tono: 'formal' | 'cercano'; citar_fuentes: boolean; max_viviendas: number; version?: number; actualizado?: string; actualizado_por?: string }

export interface EntradaBitacora { fecha: string; usuario: string; rol: string; accion: string; id: string; version: number; cambios: string[] }
