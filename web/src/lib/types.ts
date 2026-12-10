// Tipos del contrato común (contrato/CONTRATO.md). No inventar campos aquí sin pedirlos al integrador.
export type Nivel = 'critico' | 'alto' | 'medio' | 'bajo';
export type Medida = 'reubicar' | 'mitigar' | 'vigilar' | 'comunicar';
export type TipoAmenaza = 'inundacion' | 'deslizamiento' | 'incendio_forestal';
// funcionario = equipo de prevención; campo = funcionario de campo; publico = ciudadanía.
export type Rol = 'funcionario' | 'campo' | 'publico';
export type CategoriaOficial = 'alto_no_mitigable' | 'alto_mitigable' | 'medio' | 'bajo';
export type PorCategoria = Partial<Record<CategoriaOficial, { inmuebles: number; personas: number }>>;
export interface AlertaTemprana { umbral_lluvia_mm_h: number; accion: string; fuente: string }

export interface Contribucion { variable: string; etiqueta: string; valor: string | number; aporte: number }

export interface InmuebleRiesgo {
  id_inmueble: string; barrio: string; localidad: string; id_zona: string;
  tipo_amenaza: TipoAmenaza; nivel_amenaza: 'alta' | 'media' | 'baja';
  lat: number; lon: number;
  num_personas: number; menores_5: number; adultos_mayores: number; personas_discapacidad: number;
  tipo_ocupacion: string; material_predominante: string | null; estado_estructural: string | null;
  anio_construccion_aprox: number; fecha_ultima_visita: string | null;
  puntaje: number; nivel: Nivel; posicion: number;
  componentes: { amenaza: number; vuln_fisica: number; vuln_social: number; exposicion: number };
  contribuciones: Contribucion[];
  medida: Medida;
  puntaje_post: number; nivel_post: Nivel;
  alertas_calidad: string[];
  // Modelo 1.2.0 (alineación oficial)
  categoria_oficial?: CategoriaOficial;
  fragilidad_sgc?: number;
  regla_medida?: string;
}

export interface HogarSinTelefono {
  id_hogar: string; num_personas: number | string; menores_5: number | string; adultos_mayores: number | string;
  personas_discapacidad: number | string; grupo_sisben?: string; tenencia?: string;
  canal_contacto_preferido?: string; acepta_notificaciones?: boolean | string;
  [k: string]: unknown;
}
export type InmuebleDetalle = InmuebleRiesgo & { hogares?: HogarSinTelefono[] };

export interface ZonaPlan {
  id_zona: string; nombre_zona: string; tipo_amenaza: string; localidad: string; barrios: string[];
  orden: number; medida_principal: Medida;
  medidas: { medida: Medida; inmuebles: number; personas: number; costo_cop: number }[];
  inmuebles: number; personas: number; criticos: number; criticos_post: number;
  personas_vulnerables_criticas: { menores_5: number; adultos_mayores: number; discapacidad: number };
  personas_vulnerables_criticas_post?: { menores_5: number; adultos_mayores: number; discapacidad: number };
  regla: string; costo_total_cop: number; umbral_lluvia_mm_h: number | null;
  alerta_temprana?: AlertaTemprana | null;
  categorias_oficiales?: PorCategoria;
}

export interface Indicadores {
  por_nivel: Record<Nivel, { inmuebles: number; personas: number }>;
  por_nivel_post: Record<Nivel, { inmuebles: number; personas: number }>;
  criticos_vulnerables: { menores_5: number; adultos_mayores: number; discapacidad: number };
  criticos_vulnerables_post?: { menores_5: number; adultos_mayores: number; discapacidad: number };
  meta: { criticos_antes: number; criticos_despues: number; personas_que_bajan: number; descripcion?: string; costo_total_cop?: number; altos_y_criticos_antes?: number; altos_y_criticos_despues?: number };
  calidad_datos: { regla: string; filas: number }[];
  capa_oficial?: { por_categoria: PorCategoria; criticos_por_categoria?: PorCategoria; nota?: string; fuentes?: { id: string; nombre: string; url: string; aplica: string }[] };
}

export interface AnioHistorico { anio: number; emergencias: number; personas_afectadas: number; viviendas_afectadas: number; viviendas_destruidas: number; por_tipo: Record<string, number> }
export interface SerieAnual {
  historico: AnioHistorico[];
  promedio: { emergencias: number; personas_afectadas: number; viviendas_afectadas: number };
  ahora: { anio: number; hasta: string | null; emergencias: number; personas_afectadas: number; viviendas_afectadas: number; criticos: number; personas_alto_o_critico: number };
  proyeccion: { anio: number; emergencias_esperadas: number; sin_plan: { personas_afectadas: number; criticos: number }; con_plan: { personas_afectadas: number; criticos: number; inversion_acumulada_cop: number; avance_pct: number } }[];
  resumen: { anios: number; costo_plan_cop: number; inversion_por_anio_cop: number; personas_afectadas_evitadas: number };
  origen: { historico: string; proyeccion: string };
  referencias_reales: { cifra: string; fuente: string; url: string }[];
}

export interface Finanzas {
  costo_plan_cop: number; personas_que_bajan: number; costo_por_persona_cop: number | null; criticos: { antes: number; despues: number };
  reubicar_todos_cop: number; ahorro_frente_a_reubicar_cop: number; obras_colectivas_cop: number;
  medidas: { medida: 'mitigar' | 'reubicar' | 'vigilar' | 'comunicar'; inmuebles: number; personas: number; costo_cop: number; costo_por_persona_cop: number }[];
  zonas: { id_zona: string; nombre_zona: string; orden: number; medida_principal: string; costo_cop: number; criticos: number; criticos_post: number; personas_protegidas: number; costo_por_persona_cop: number | null; reubicar_todos_cop: number | null }[];
  etapas: { meta_pct: number; monto_cop: number; criticos_que_bajan: number; vulnerables_que_salen_de_critico: number; costo_por_critico_evitado_cop: number | null }[];
  por_anio: { anio: number; inversion_cop: number; acumulado_cop: number; avance_pct: number; criticos: number; afectados_evitados: number }[];
  afectados_evitados: number | null;
  sistema: { licencias_cop: number; ia_por_consulta_cop: number; pc_referencia_cop: number; sms_cop: number; nota: string };
  referencia_ahorro: { por_peso: number; fuente: string; url: string };
  nota: string;
}

export interface Modelo { version: string; pesos: Record<string, number>; rangos: Record<Nivel, [number, number]>; descripcion: string }

// personas es null si el grupo tiene menos de 5 viviendas (supresión de celdas pequeñas).
export interface Agregado { clave: string; inmuebles: number; personas: number | null; por_nivel: Record<Nivel, number> }

export interface AlertaLluvia { id_zona: string; estacion: string; nombre_estacion?: string; lluvia_mm_h: number; umbral: number | null; en_alerta: boolean; fuente?: 'open-meteo' | 'historico_reto'; etiqueta_fuente?: string }

export interface ResultadoNotificacion {
  enviados: number; omitidos_sin_consentimiento: number; no_notificables_sin_canal?: number; canales: Record<string, number>; sin_canal_por_valor?: Record<string, number>;
  mensaje_individual?: string; nota?: string; alerta_general?: { alcance: string; mensaje: string };
  por_canal?: { canal: CanalNotificacion; nombre: string; hogares: number; mensaje_formateado: string | null }[];
  proveedor?: { id: string; nombre: string; modo: string };
  via?: 'ZommIA';
}

export type CanalNotificacion = 'whatsapp' | 'telegram' | 'sms' | 'llamada' | 'app' | 'sin_canal';

export interface Estado {
  ia: { llm: unknown; embeddings: unknown };
  modelos?: unknown;
  datos?: { inmuebles: number; zonas: number };
}

export type EventoIA =
  | { tipo: 'fuentes'; fuentes: { n: number; fuente: string }[] }
  | { tipo: 'texto'; t: string }
  | { tipo: 'fin'; ms: number }
  | { tipo: 'error'; mensaje: string };

export interface Filtros { localidad: string; barrio: string; zona: string; tipo: string; nivel: string }

/** Inmueble como lo ve el rol campo: datos físicos y conteos de personas (sin hogares). */
export interface InmuebleCampo {
  id_inmueble: string; barrio: string; localidad: string; id_zona: string; tipo_amenaza: TipoAmenaza; nivel_amenaza: string;
  lat: number; lon: number; material_predominante: string | null; estado_estructural: string | null;
  pendiente_terreno_pct: number | null; tiene_muro_contencion: boolean | null; tiene_alcantarillado: boolean | null;
  distancia_cauce_m: number | null; distancia_vegetacion_m: number | null; anio_construccion_aprox: number | null;
  fecha_ultima_visita: string | null; uso?: string | null; tipo_ocupacion?: string | null;
  nivel: Nivel; puntaje: number; posicion: number; medida: Medida; motivo_medida: string | null;
  num_personas: number; num_vulnerables: number; alertas_calidad?: string[];
}
export interface VisitaPendiente extends InmuebleCampo {
  motivos: string[];
  visita_registrada: { id_visita: string; fecha: string; estado: string; fotoId?: string } | null;
}
export interface NuevaVisita {
  id_inmueble: string; estado_estructural: 'Bueno' | 'Regular' | 'Malo'; material: string;
  tiene_muro: boolean; observaciones: string; requiere_reubicacion: boolean;
  fotoId?: string;
}
export interface Visita extends NuevaVisita { id_visita: string; fecha: string; registrada_por: Rol; id_zona: string; barrio: string; estado: string; estado_texto: string }

/* ---------- calidad de datos (GET /api/calidad) ---------- */
export type AccionCalidad = 'corregido' | 'imputado' | 'excluido' | 'marcado';
export interface ReglaCalidad { tabla: string; regla: string; nombre: string; registros: number; corregidos: number; imputados: number; excluidos: number; marcados: number; ejemplo?: string }
export interface FilaRegistro { tabla: string; id_registro: string; regla: string; campo: string; valor_original: unknown; valor_corregido: unknown; accion: AccionCalidad; motivo: string }
export interface Calidad {
  filas_leidas: Record<string, number>;
  hallazgos: number; corregidos: number; imputados: number; excluidos: number; marcados: number; inmuebles_con_hallazgos: number;
  por_regla: ReglaCalidad[];
  confiabilidad_por_zona: { id_zona: string; nombre_zona?: string; inmuebles: number; con_hallazgos: number; confiable_pct: number; nivel: 'alta' | 'media' | 'baja' }[];
  nota: string;
  registro?: FilaRegistro[];
  total_registro?: number;
  confiabilidad_global_pct?: number;
  por_tipo?: Record<string, { registros: number; corregidos: number; imputados: number; excluidos: number; marcados: number }>;
  impacto?: { sin_validar: CifrasImpacto; validado: CifrasImpacto; diferencia: Partial<CifrasImpacto> };
  contraste_real?: ContrasteReal | { error: string } | null;
}
/** Contraste con la geografía real (solo marca; no cambia el registro ni la confiabilidad). */
export interface ContrasteReal {
  nota: string; reglas: Record<string, string>; fuentes: string[];
  resumen: { inmuebles: number; con_barrio_real: number; con_sector_real: number; barrio_coincide: number; localidad_coincide: number; en_cuerpo_de_agua: number; fuera_del_distrito: number; fuera_del_perimetro_pot?: number; direccion_evaluada: number; direccion_no_cuadra: number; fuera_por_municipio?: { nombre: string; inmuebles: number }[] };
  por_zona: { id_zona: string; tipo_amenaza: string; inmuebles: number; en_cuerpo_de_agua: number; fuera_del_distrito: number; direccion_no_cuadra: number; localidad_no_cuadra: number; fuera_del_perimetro_pot?: number; barrios_reales: { nombre: string; inmuebles: number }[]; municipios_fuera?: { nombre: string; inmuebles: number }[]; arroyo_real_mediana_m?: number | null; distancia_cauce_dato_mediana_m?: number | null }[];
  barrios: { barrio_muestra: string; inmuebles: number; barrios_reales: { nombre: string; inmuebles: number }[] }[];
  eventos: { total: number; en_cuerpo_de_agua: number; fuera_del_distrito: number; fuera_por_municipio?: { nombre: string; inmuebles: number }[] };
  estaciones: { total: number; en_cuerpo_de_agua: number; fuera_del_distrito: number };
  casos?: { tabla: string; id_registro: string; regla: string; accion: 'marcado'; detalle: string }[];
}
export interface CifrasImpacto {
  inmuebles: number; personas: number; criticos: number; criticos_despues_del_plan: number; personas_criticas: number;
  altos_y_criticos: number; reubicar: number; mitigar: number; personas_que_bajan: number; costo_total_cop: number; primera_zona?: string;
}
/** Errores (lo que se corrigió, imputó o excluyó) frente a observaciones (marcas para revisar en campo). */
export const erroresYObservaciones = (c: Calidad) => {
  const obs = c.por_tipo?.observaciones?.registros ?? 0;
  return { errores: c.hallazgos - obs, observaciones: obs };
};

/* ---------- /api/servicios (vista Configuración; sin secretos) ---------- */
export interface VariableEntorno { nombre: string; configurada: boolean }
export interface Adaptador {
  id: string; nombre: string; entidad: string; alimenta: string;
  estado: 'conectado' | 'disponible' | 'convenio'; licencia: string; url: string | null; nota?: string;
}
export type EstadoModeloIA = 'no_descargado' | 'no_cargado' | 'cargando' | 'listo' | 'error' | 'apagado';
export interface ModeloIA { id: string; nombre: string; uso: string; estado: EstadoModeloIA; experimental: boolean; en_disco: boolean; tamano_mb: number; licencia: string; error: string | null }

export type ModoAviso = 'prueba' | 'real';

export interface Servicios {
  generado: string;
  servidor: { estado: string; activo_desde: string; segundos_activo: number; node: string; variables: VariableEntorno[] };
  ia: {
    motor: string; llm: string; embeddings: string; dispositivo: string;
    estado_llm: string; estado_embeddings: string; error: string | null;
    indice: { documentos: number; indexados: number; pct: number };
    ms_carga: { llm: number | null; embeddings: number | null; indice: number | null };
    latencia: { respuestas: number; ms_media: number | null; ms_media_ia: number | null; ms_media_primer_texto: number | null; por_origen: Record<string, number> };
    modelos?: ModeloIA[];
    llm_elegido?: { id: string; nombre: string; motivo: string; ajuste_4b: string | null };
    recursos?: { fuente: 'qvac' | 'os'; ram_total_gb: number | null; ram_libre_gb: number | null; cpu: string | null; nucleos: number | null; actualizado: string | null; error: string | null };
    rerank?: { modo: string; k: number; umbral: number | null; activo: boolean };
    cancelaciones?: number; reintentos?: number;
    inferencia?: { proveedor: 'local' | 'fabric'; texto: string; url_configurada: boolean; token_configurado: boolean; fabric_disponible?: boolean; motivo_fabric?: string | null; local_disponible?: boolean };
    nodo?: { equipo: string; p2p: string; pares: number | null };
    variables: VariableEntorno[];
  };
  territorio: {
    id: string; municipio: string; departamento: string; divipola: string; fuente: string; ultima_carga: string; modelo: string;
    registros: { inmuebles: number; hogares: number; zonas: number };
    calidad: { hallazgos: number; corregidos: number; imputados: number; excluidos: number; marcados: number; confiabilidad_global_pct: number };
    capas_abiertas: { id: string; nombre: string; entidad: string; tipo: string; url: string; licencia: string; verificado: string; estado: string; uso: string | null }[];
    variables: VariableEntorno[];
  };
  adaptadores: Adaptador[];
  datos_abiertos?: FuenteAbierta[];
  notificaciones: { proveedor: string; nombre: string; modo: ModoAviso; configurado: boolean; canales: { id: string; nombre: string; configurado?: boolean; aviso?: string | null; nota?: string }[]; nota: string; variables: VariableEntorno[] };
  cap: { version: string; status: string; exporta: boolean; endpoint: string; remitente: string };
  pwa: { manifest: boolean; service_worker: boolean };
}

/* ---------- base de conocimiento del chat (GET /api/kb, solo Prevención) ---------- */
export type TipoKb = 'norma' | 'guia' | 'plan' | 'protocolo' | 'metodologia' | 'otro';
export type VisibilidadKb = 'publica' | 'interna';
export type VigenciaKb = 'vigente' | 'derogada' | 'en_revision';
export interface DocKb {
  id: string; titulo: string; tipo: TipoKb; fuente?: string; url?: string; fecha?: string;
  vigencia: VigenciaKb; visibilidad: VisibilidadKb; activo: boolean; resumen?: string; incluir?: string;
  archivo_original?: string; creado?: string; actualizado?: string; actualizado_por?: string;
  hash: string; caracteres: number; fragmentos: number; indexado: boolean | null;
}
export interface DocKbTexto extends DocKb { texto: string; incluido?: boolean }
export interface EstadoKb {
  estado: 'sin_cargar' | 'esperando_modelo' | 'indexando' | 'al_dia' | 'solo_palabras' | 'error';
  documentos: number; activos: number; fragmentos: number; indexados: number; ultima: string | null;
  cambios: { embeddings_nuevos: number; reusados: number; pendiente: boolean } | null; error: string | null; modelo: string; embeddings: string;
}
export interface ListaKb {
  total: number; documentos: DocKb[]; indice: EstadoKb;
  opciones: { tipos: TipoKb[]; visibilidades: VisibilidadKb[]; vigencias: VigenciaKb[]; extensiones: string[]; max_mb: number };
}
export interface RegistroKb { fecha: string; accion: 'crear' | 'editar' | 'desactivar' | 'activar' | 'eliminar'; id: string; usuario: string; rol: string; campos?: string[]; titulo?: string; archivo?: string }

/* ---------- datos abiertos (GET /api/datos-abiertos, solo Prevención) ---------- */
export type EstadoDatoAbierto = 'en_uso' | 'sin_datos' | 'sin_respuesta' | 'requiere_convenio' | 'consultando';
export interface FuenteAbierta {
  id: string; nombre: string; entidad: string; alimenta: string; estado: EstadoDatoAbierto; nota?: string;
  dataset?: string; licencia?: string; url?: string; consultado_en?: string | null; actualizado_en?: string | null;
  desactualizado?: boolean; datos?: Record<string, unknown> | null;
}
export interface DatosAbiertos { divipola: string; municipio: string | null; portal: string; fuentes: FuenteAbierta[]; convenio: FuenteAbierta[] }
