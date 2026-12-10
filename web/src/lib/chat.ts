// Chat principal: tipos de las partes del stream (data-accion, data-tarjeta, data-fuentes), transporte hacia
// /api/chat y un enrutador de respaldo en el cliente que emite las mismas partes con la API REST existente,
// para que la demo funcione aunque /api/chat todavía no exista o falle.
import { DefaultChatTransport, type UIMessage } from 'ai';
import { avisarSesionVencida, cabecerasCsrf } from './sesion';
import type { Calidad, Indicadores, InmuebleCampo, InmuebleRiesgo, Medida, Rol, VisitaPendiente, ZonaPlan } from './types';
import type { EntornoAbierto, LugarHallado, PuntoBuscado } from './publico';

import { api, ErrorPermiso, streamIA, type RutaIA } from './api';
import { AMENAZA, MEDIDA, NIVEL, cop, n } from './dominio';

/* ---------- partes del stream ---------- */
export type BBox = [number, number, number, number];
export type Accion =
  | { tipo: 'filtrar'; amenaza?: string | null; zonas?: string[]; bbox?: BBox | null }
  /** abrir: además abre el detalle del inmueble (herramienta abrir_inmueble, solo Prevención). */
  | { tipo: 'inmueble'; id: string; lat: number; lon: number; id_zona?: string; abrir?: boolean }
  | { tipo: 'zona'; id_zona: string; bbox?: BBox | null }
  | { tipo: 'general' }
  | { tipo: 'lluvia'; zonas_en_alerta: string[]; mm: number; origen?: 'usuario' | 'estaciones'; fecha_hora?: string | null }
  | { tipo: 'propagacion'; id_zona: string; geojson: GeoJSON.FeatureCollection | null; bbox?: BBox | null }
  | { tipo: 'descargar'; url: string; nombre?: string }
  /** Herramienta abrir_panel del agente (server/ia/herramientas.js). */
  | { tipo: 'abrir_panel'; panel: string; id_zona?: string; direccion?: string; params?: Record<string, string> }
  /** Enfoca un punto (una dirección consultada o el centro de un barrio) y lo marca en el mapa. */
  | { tipo: 'punto'; lon: number; lat: number; zoom?: number; bbox?: BBox | null; etiqueta?: string }
  /** Descarga un documento en PDF de /api/documentos (plan por zona o plan territorial). */
  | { tipo: 'documento'; ruta: string; nombre: string; titulo?: string };

export interface ZonaResumen { id_zona: string; nombre_zona: string; criticos: number; inmuebles: number; personas: number; medida_principal: Medida; orden: number }
export interface Propagacion {
  id_zona?: string; nombre_zona?: string; tipo_amenaza?: string;
  viviendas_expuestas: number; personas_expuestas: number;
  // El backend los declara como `unknown`: se aceptan número u objeto de conteos.
  vulnerables_expuestos: unknown; fuera_de_la_zona: unknown;
  historico?: unknown;
  corta_la_cadena?: { medida: string; descripcion: string; fuente: string } | null;
  supuestos?: unknown;
  expuestas_por_salto?: { salto: number; viviendas: number }[];
  expuestas_por_nivel?: Partial<Record<'critico' | 'alto' | 'medio' | 'bajo', number>>;
  distancia_max_m?: number;
  estimacion_local?: boolean;
}
export interface LluviaZona { id_zona: string; nombre_zona: string; umbral: number | null; mm: number | null; pct_umbral: number | null; en_alerta: boolean; accion?: string | null; estacion?: string; fecha_hora?: string }

export type Tarjeta =
  | { tipo: 'zonas'; datos: ZonaResumen[] }
  | { tipo: 'inmueble'; datos: InmuebleRiesgo }
  | { tipo: 'plan'; datos: ZonaPlan }
  | { tipo: 'indicadores'; datos: Indicadores }
  | { tipo: 'lluvia'; datos: LluviaZona[] }
  | { tipo: 'aviso_privacidad'; datos: { mensaje: string } }
  | { tipo: 'propagacion'; datos: Propagacion }
  | { tipo: 'visitas'; datos: VisitaPendiente[]; total?: number; id_zona?: string | null; nombre_zona?: string | null }
  | { tipo: 'checklist'; datos: Checklist }
  | { tipo: 'mi_barrio'; datos: MiBarrio }
  | { tipo: 'ficha'; datos: InmuebleRiesgo }
  | { tipo: 'calidad'; datos: Calidad }
  | { tipo: 'documento'; datos: Documento }
  | { tipo: 'direccion'; datos: DireccionChat }
  | { tipo: 'barrio'; datos: BarrioChat }
  | { tipo: 'presupuesto'; datos: Presupuesto }
  | { tipo: 'proyeccion'; datos: ProyeccionPlan }
  | { tipo: 'plan_visitas'; datos: PlanVisitas };

/** Conteo por nivel de un escenario (server/datos/escenarios.js). */
export interface ConteoEscenario {
  por_nivel: Record<'critico' | 'alto' | 'medio' | 'bajo', { inmuebles: number; personas: number }>;
  criticos: number; altos: number; personas_criticas: number; personas_alto_o_critico: number;
  vulnerables_criticos: { menores_5: number; adultos_mayores: number; discapacidad: number }; vulnerables_criticos_total: number;
}
/** /presupuesto: qué se financia con un monto y cuánto baja el riesgo. */
export interface Presupuesto {
  monto_cop: number; usado_cop: number; sobrante_cop: number; criterio: 'orden' | 'eficiencia' | 'vulnerables'; criterio_texto: string;
  costo_plan_completo_cop: number; cubre_pct: number; antes: ConteoEscenario; con_presupuesto: ConteoEscenario; plan_completo: ConteoEscenario;
  criticos_que_bajan: number; personas_que_salen_de_critico: number; vulnerables_que_salen_de_critico: number; logro_de_la_meta_pct: number;
  costo_por_critico_evitado_cop: number | null;
  zonas: { id_zona: string; nombre_zona: string; tipo_amenaza: string; orden: number; costo_total_cop: number; asignado_cop: number; cobertura_pct: number; completa: boolean;
    obra_cop: number; obra_financiada: boolean | null; viviendas_financiadas: number; reubicaciones: number; criticos: number; criticos_con_presupuesto: number; criticos_con_plan_completo: number }[];
  pendientes: { id_zona: string; nombre_zona: string; falta_cop: number }[];
  comparacion?: { criterio: string; texto: string; criticos_que_bajan: number; vulnerables_que_salen_de_critico: number; personas_que_salen_de_critico: number; usado_cop: number }[];
  supuestos: string[];
}
/** /proyeccion: qué pasa si se aplica el plan. */
export interface ProyeccionPlan {
  alcance: { id_zona?: string; nombre_zona?: string; tipo_amenaza?: string; orden?: number; territorio?: boolean; zonas?: number };
  con_presupuesto: { monto_cop: number; usado_cop: number; cubre_pct: number } | null;
  antes: ConteoEscenario; despues: ConteoEscenario;
  puntaje_medio: { antes: number; despues: number | null };
  inmuebles_que_bajan: number | null; personas_que_bajan: number | null;
  como_baja_el_riesgo: { medida: string; componente: string; inmuebles: number; personas: number; texto: string }[];
  por_anio: { emergencias_esperadas: number; probabilidad_pct: number | null; personas_afectadas_hoy: number; personas_afectadas_con_plan: number; nota: string };
  costo_cop: number;
}
/** /ruta (Campo): jornadas de visitas según la capacidad diaria. */
export interface PlanVisitas {
  zona: string | null; por_dia: number; dias: number; pendientes_total: number; programadas: number; dias_para_todas: number; semanas_para_todas: number;
  criticas_programadas: number; vulnerables_cubiertos: number;
  jornadas: { dia: number; zonas: string[]; barrios: string[]; km: number; horas: number; cabe_en_jornada: boolean;
    visitas: { orden: number; id_inmueble: string; id_zona: string; barrio: string; tipo_amenaza: string; nivel: string; medida: string; lat: number; lon: number; personas: number; vulnerables: number; motivos: string[] }[] }[];
  supuestos: { minutos_por_visita: number; km_por_hora: number; jornada_horas: number; factor_calles: number };
}

/** PDF que el chat puede entregar (comando /pdf o herramienta descargar_plan_pdf). */
export interface Documento { ruta: string; nombre: string; titulo: string }
/** Resultado de /direccion: el punto consultado y su exposición (nunca datos de una vivienda de la muestra). */
export interface DireccionChat {
  estado: string; mensaje: string; direccion: string | null;
  punto?: PuntoBuscado; exposicion?: string; nivel?: string; nivel_texto?: string; titulo?: string; explicacion?: string;
  zona?: { id_zona: string; nombre_zona: string; tipo_amenaza: string; franja: string | null; distancia_m: number } | null;
  cauce_m?: number | null; en_alerta?: boolean; entorno?: EntornoAbierto | null; linea_emergencias?: string;
  candidatos?: { nombre: string }[]; lugares?: LugarHallado[];
}
/** Resultado de /barrio: lo del POT real y, si está en la muestra, sus cifras agregadas. */
export interface BarrioChat {
  encontrado: boolean; nombre: string; localidad: string | null;
  pot: {
    area_ha: number; sectores: number; vecinos: string[];
    arroyos: { nombre: string; estado: string; distancia_m: number; cuenca?: string }[];
    proteccion: { areas: number; distancia_m: number; tipos: string[] } | null;
    cienagas: { nombre: string; distancia_m: number }[];
    plan_comunitario: { barrio: string; fecha: string | null; fenomenos?: string; puntos_de_encuentro: string; rutas_de_evacuacion: string } | null;
    centro: [number, number]; bbox: BBox;
  } | null;
  texto_pot: string | null;
  muestra: { barrio: string; viviendas: number; personas: number; por_nivel: Record<string, number>; puntaje_promedio: number } | null;
  zonas: { id_zona: string; nombre_zona: string; tipo_amenaza: string; orden: number; medida_principal: Medida; criticos: number }[];
  fuente: string;
}

export interface Checklist {
  inmueble: InmuebleCampo & { motivos: string[] };
  amenaza: string;
  items: { tema: string; pregunta: string; dato: string }[];
  nota: string;
  visita_registrada: { id_visita: string; fecha: string; estado_texto?: string } | null;
}
export interface MiBarrio {
  barrio: string; localidad?: string; viviendas: number; personas: number; viviendas_alto_o_muy_alto: number;
  nivel: 'muy alto' | 'alto' | 'medio' | 'bajo';
  por_nivel: { muy_alto: number; alto: number; medio: number; bajo: number };
  zonas: { id_zona: string; nombre_zona: string; tipo_amenaza: string; viviendas: number; alerta_lluvia: boolean | null; accion_alerta: string | null }[];
  fecha_lluvia: string | null;
  que_hacer: { tipo_amenaza: string; antes: string[]; durante: string[] }[];
  linea_emergencias: string;
}

export type Fuente = { n: number; fuente: string; id?: string; extracto?: string; score?: number; tipo?: string; kb_id?: string; url?: string | null; entidad?: string | null };
export interface ChatMetadata {
  intencion?: string; rol?: Rol;
  origen?: 'qvac' | 'cache' | 'plantilla' | 'reglas' | 'privacidad' | 'sin_datos' | 'respaldo' | null;
  modelo?: string | null; busqueda?: string; ms?: number; ms_primer_data?: number | null; ms_primer_texto?: number | null;
}
export type MensajeChat = UIMessage<ChatMetadata, { accion: Accion; tarjeta: Tarjeta; fuentes: Fuente[] | { fuentes: Fuente[] } }>;

// La tarjeta puede venir como {tipo, datos} o {tipo, data}; se normaliza.
export function normalizarTarjeta(t: unknown): Tarjeta | null {
  const o = t as { tipo?: string; datos?: unknown; data?: unknown } | null;
  if (!o?.tipo) return null;
  const { data, ...resto } = o;
  return { ...resto, datos: o.datos ?? data } as Tarjeta;
}
export const listaFuentes = (f: unknown): Fuente[] => (Array.isArray(f) ? f : ((f as { fuentes?: Fuente[] })?.fuentes ?? []));

/* ---------- transporte con respaldo ---------- */
export function crearTransporte(rol: () => Rol) {
  return new DefaultChatTransport<MensajeChat>({
    api: '/api/chat',
    headers: () => ({ 'X-Rol': rol(), ...cabecerasCsrf() }),
    fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
      try {
        const r = await fetch(url, init);
        const tipo = r.headers.get('content-type') ?? '';
        if (r.ok && (r.headers.get('x-vercel-ai-ui-message-stream') || tipo.includes('event-stream'))) return r;
        if (r.status === 403) return r;
        if (r.status === 401) { avisarSesionVencida(); return r; }
      } catch (e) {
        if (init?.signal?.aborted) throw e;
      }
      return respaldo(init, rol());
    }) as typeof fetch,
  });
}

/* ---------- enrutador de respaldo (cliente) ---------- */
type Escribir = (parte: Record<string, unknown>) => void;

function textoDelUltimo(init?: RequestInit): string {
  try {
    const cuerpo = JSON.parse(String(init?.body ?? '{}')) as { messages?: { role: string; parts?: { type: string; text?: string }[] }[] };
    const u = [...(cuerpo.messages ?? [])].reverse().find((m) => m.role === 'user');
    return (u?.parts ?? []).filter((p) => p.type === 'text').map((p) => p.text ?? '').join(' ').trim();
  } catch { return ''; }
}

function respaldo(init: RequestInit | undefined, rol: Rol): Response {
  const pregunta = textoDelUltimo(init);
  const senal = init?.signal ?? undefined;
  const cod = new TextEncoder();
  const cuerpo = new ReadableStream<Uint8Array>({
    async start(ctl) {
      const escribir: Escribir = (p) => { try { ctl.enqueue(cod.encode(`data: ${JSON.stringify(p)}\n\n`)); } catch { /* cerrado */ } };
      escribir({ type: 'start', messageMetadata: { rol, origen: 'respaldo' } });
      escribir({ type: 'start-step' });
      try {
        await enrutar(pregunta, rol, escribir, senal);
      } catch (e) {
        escribir({ type: 'error', errorText: e instanceof Error ? e.message : 'Error en el asistente' });
      }
      escribir({ type: 'finish-step' });
      escribir({ type: 'finish', finishReason: 'stop' });
      try { ctl.enqueue(cod.encode('data: [DONE]\n\n')); ctl.close(); } catch { /* cerrado */ }
    },
  });
  return new Response(cuerpo, { headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } });
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

let cacheZonas: Promise<GeoJSON.FeatureCollection> | null = null;
async function bboxDe(ids: string[], rol: Rol): Promise<BBox | undefined> {
  cacheZonas ??= api.zonas(rol);
  const fc = await cacheZonas;
  let b: BBox | undefined;
  for (const f of fc.features) {
    if (f.properties?.elemento !== 'zona' || !ids.includes(f.properties?.id_zona)) continue;
    const g = f.geometry;
    const pts = g.type === 'Polygon' ? g.coordinates.flat() : g.type === 'MultiPolygon' ? g.coordinates.flat(2) : [];
    for (const [x, y] of pts as [number, number][]) b = b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y];
  }
  return b;
}

async function texto(escribir: Escribir, t: string, senal?: AbortSignal) {
  const id = `t-${Date.now()}`;
  escribir({ type: 'text-start', id });
  for (const p of t.match(/\S+\s*/g) ?? []) {
    if (senal?.aborted) break;
    escribir({ type: 'text-delta', id, delta: p });
    await new Promise((r) => setTimeout(r, 12));
  }
  escribir({ type: 'text-end', id });
}

// Texto en streaming desde la IA local (QVAC) por las rutas /api/ia/* existentes.
async function textoIA(escribir: Escribir, ruta: RutaIA, cuerpo: Record<string, string>, rol: Rol, senal?: AbortSignal) {
  const id = `t-${Date.now()}`;
  let abierto = false;
  await streamIA(ruta, cuerpo, rol, (ev) => {
    if (ev.tipo === 'texto') {
      if (!abierto) { escribir({ type: 'text-start', id }); abierto = true; }
      escribir({ type: 'text-delta', id, delta: ev.t });
    } else if (ev.tipo === 'fuentes') escribir({ type: 'data-fuentes', data: ev.fuentes });
    else if (ev.tipo === 'error') escribir({ type: 'error', errorText: ev.mensaje });
  }, senal);
  if (abierto) escribir({ type: 'text-end', id });
}

const AMENAZAS: [RegExp, string][] = [[/inunda|arroyo|cauce/, 'inundacion'], [/desliza|ladera|loma/, 'deslizamiento'], [/incendio|forestal|vegetal/, 'incendio_forestal']];

async function enrutar(pregunta: string, rol: Rol, escribir: Escribir, senal?: AbortSignal) {
  const q = sinTildes(pregunta);
  const plan = [...(await api.plan(rol))].sort((a, b) => a.orden - b.orden);
  const tarjeta = (t: Tarjeta) => escribir({ type: 'data-tarjeta', data: t });
  const accion = (a: Accion) => escribir({ type: 'data-accion', data: a });

  // 1. Un inmueble concreto
  const inm = pregunta.match(/INM-?\s?(\d{3,6})/i);
  if (inm) {
    const id = `INM-${inm[1].padStart(5, '0')}`;
    if (rol !== 'funcionario') {
      tarjeta({ tipo: 'aviso_privacidad', datos: { mensaje: 'En la consulta pública no se muestran inmuebles individuales ni datos de los hogares (Ley 1581 de 2012). Puede preguntar por una zona o un barrio.' } });
      accion({ tipo: 'general' });
      return texto(escribir, 'Por privacidad, ese dato solo lo puede ver un funcionario. Si quiere, le muestro cómo está la zona.', senal);
    }
    try {
      const x = await api.inmueble(rol, id);
      accion({ tipo: 'inmueble', id: x.id_inmueble, lat: x.lat, lon: x.lon });
      tarjeta({ tipo: 'inmueble', datos: x });
      return textoIA(escribir, 'explicar', { id_inmueble: x.id_inmueble }, rol, senal);
    } catch (e) {
      if (e instanceof ErrorPermiso) throw e;
      return texto(escribir, `No encontré el inmueble ${id}.`, senal);
    }
  }

  // 2. Lluvia: "¿qué pasa si llueve 47 mm?"
  if (/llov|lluvia|llueve|aguacero|mm/.test(q)) {
    const mm = Number((q.match(/(\d+(?:[.,]\d+)?)\s*(mm|milimetros)?/)?.[1] ?? '47').replace(',', '.'));
    const datos: LluviaZona[] = plan.filter((z) => z.umbral_lluvia_mm_h != null).map((z) => ({
      id_zona: z.id_zona, nombre_zona: z.nombre_zona, umbral: z.umbral_lluvia_mm_h, mm,
      pct_umbral: z.umbral_lluvia_mm_h ? Math.round((mm / z.umbral_lluvia_mm_h) * 100) : null,
      en_alerta: z.umbral_lluvia_mm_h != null && mm >= z.umbral_lluvia_mm_h,
    })).sort((a, b) => Number(b.en_alerta) - Number(a.en_alerta) || (b.pct_umbral ?? 0) - (a.pct_umbral ?? 0));
    const alerta = datos.filter((d) => d.en_alerta);
    accion({ tipo: 'lluvia', zonas_en_alerta: alerta.map((d) => d.id_zona), mm });
    tarjeta({ tipo: 'lluvia', datos });
    const personas = plan.filter((z) => alerta.some((a) => a.id_zona === z.id_zona)).reduce((a, z) => a + z.personas, 0);
    return texto(escribir, alerta.length
      ? `Con ${n(mm)} mm/h, ${alerta.length} de ${datos.length} zonas superan su umbral de alerta. Allí viven ${n(personas)} personas. ${rol === 'funcionario' ? 'Puede preparar el aviso a los hogares que dieron su consentimiento; sale solo con su aprobación.' : 'La alcaldía avisa a los hogares que aceptaron recibir notificaciones.'}`
      : `Con ${n(mm)} mm/h ninguna zona supera su umbral de alerta.`, senal);
  }

  // 3. Meta e indicadores
  if (/meta|indicador|como vamos|avance|reduccion|resultado/.test(q)) {
    const ind = await api.indicadores(rol);
    accion({ tipo: 'general' });
    tarjeta({ tipo: 'indicadores', datos: ind });
    const m = ind.meta;
    const red = m.criticos_antes ? Math.round(((m.criticos_antes - m.criticos_despues) / m.criticos_antes) * 100) : 0;
    return texto(escribir, `Hoy hay ${n(m.criticos_antes)} inmuebles en nivel crítico. Con el plan completo quedarían ${n(m.criticos_despues)}, una reducción del ${red} %, y ${n(m.personas_que_bajan)} personas bajarían al menos un nivel de riesgo.`, senal);
  }

  // 4. Plan de una zona concreta (por nombre, barrio o código)
  const zona = plan.find((z) => q.includes(sinTildes(z.id_zona)))
    ?? plan.find((z) => sinTildes(z.nombre_zona).replace(/^(inundacion|ladera|cobertura vegetal)\s*/, '').split(/\s*-\s*/).some((p) => p.length > 3 && q.includes(p)))
    ?? plan.find((z) => z.barrios.some((b) => q.includes(sinTildes(b))));

  // 4a. Propagación: "¿hasta dónde llega si se desborda ZI-01?"
  if (/desbord|propaga|hasta donde|aguas abajo|se rebosa|efecto domino|cadena/.test(q)) {
    const z = zona ?? plan.find((p) => p.tipo_amenaza === 'inundacion') ?? plan[0];
    const r = await obtenerPropagacion(z, rol);
    accion({ tipo: 'propagacion', id_zona: z.id_zona, geojson: r.geojson, bbox: r.bbox ?? await bboxDe([z.id_zona], rol) });
    tarjeta({ tipo: 'propagacion', datos: { ...r.datos, id_zona: z.id_zona, nombre_zona: z.nombre_zona } });
    const dd = r.datos;
    return texto(escribir, `Si se desborda ${z.nombre_zona}, el agua alcanzaría unas ${n(dd.viviendas_expuestas)} viviendas con ${n(dd.personas_expuestas)} personas${typeof dd.fuera_de_la_zona === 'number' && dd.fuera_de_la_zona ? `, ${n(dd.fuera_de_la_zona)} de ellas fuera de la zona` : ''}.${dd.corta_la_cadena ? ` Lo que corta la cadena: ${dd.corta_la_cadena.medida.toLowerCase()}.` : ''}${dd.estimacion_local ? ' Es una estimación local con supuestos nuestros, porque el cálculo de propagación del servidor no respondió.' : ''}`, senal);
  }
  if (zona) {
    accion({ tipo: 'zona', id_zona: zona.id_zona, bbox: await bboxDe([zona.id_zona], rol) });
    tarjeta({ tipo: 'plan', datos: zona });
    // /api/ia/plan-zona es solo para funcionarios; el público pregunta con contexto agregado.
    return rol === 'funcionario'
      ? textoIA(escribir, 'plan-zona', { id_zona: zona.id_zona }, rol, senal)
      : textoIA(escribir, 'preguntar', { pregunta: `Explique en pocas frases el plan de prevención de la zona ${zona.nombre_zona} (${zona.id_zona}): medida principal, a cuántas personas cubre y por qué va en el puesto ${zona.orden}.` }, rol, senal);
  }

  // 5. Zonas por tipo de amenaza
  const am = AMENAZAS.find(([r]) => r.test(q))?.[1];
  if (am || /zonas|mapa|todas/.test(q)) {
    const zs = plan.filter((z) => !am || z.tipo_amenaza === am);
    accion({ tipo: 'filtrar', amenaza: am ?? null, zonas: zs.map((z) => z.id_zona), bbox: await bboxDe(zs.map((z) => z.id_zona), rol) });
    tarjeta({ tipo: 'zonas', datos: zs.map((z) => ({ id_zona: z.id_zona, nombre_zona: z.nombre_zona, criticos: z.criticos, inmuebles: z.inmuebles, personas: z.personas, medida_principal: z.medida_principal, orden: z.orden })) });
    const crit = zs.reduce((a, z) => a + z.criticos, 0), pers = zs.reduce((a, z) => a + z.personas, 0);
    const primera = zs[0];
    return texto(escribir, `Hay ${zs.length} zonas${am ? ` de ${AMENAZA[am].toLowerCase()}` : ''} con ${n(pers)} personas y ${n(crit)} inmuebles en nivel ${NIVEL.critico.nombre.toLowerCase()}.${primera ? ` La primera en el plan es ${primera.nombre_zona}: ${MEDIDA[primera.medida_principal].nombre.toLowerCase()}, con un costo estimado de ${cop(primera.costo_total_cop)}.` : ''}`, senal);
  }

  // 6. Pregunta libre: IA local con su propio contexto
  accion({ tipo: 'general' });
  return textoIA(escribir, 'preguntar', { pregunta }, rol, senal);
}

/* ---------- propagación ---------- */
// Pide GET /api/propagacion?zona=ID. Si aún no existe, arma una estimación local simple (marcada como tal):
// origen en el inicio del cauce, el cauce como línea aguas abajo y las viviendas de la zona escalonadas por distancia.
// En consulta pública no se incluyen viviendas individuales, solo el origen, el cauce y los totales.
async function obtenerPropagacion(z: ZonaPlan, rol: Rol): Promise<{ geojson: GeoJSON.FeatureCollection; bbox?: BBox; datos: Propagacion }> {
  try {
    const r = await fetch(`/api/propagacion?zona=${encodeURIComponent(z.id_zona)}`, { headers: { 'X-Rol': rol } });
    if (r.ok && (r.headers.get('content-type') ?? '').includes('json')) {
      const j = await r.json() as Record<string, unknown>;
      const datos = (j.datos ?? j) as Propagacion;
      return { geojson: (j.geojson ?? { type: 'FeatureCollection', features: [] }) as GeoJSON.FeatureCollection, bbox: j.bbox as BBox | undefined, datos };
    }
  } catch { /* respaldo */ }

  cacheZonas ??= api.zonas(rol);
  const fc = await cacheZonas;
  const cauce = fc.features.find((f) => f.properties?.elemento === 'cauce' && f.properties?.id_zona === z.id_zona && f.geometry.type === 'LineString');
  const linea = cauce ? (cauce.geometry as GeoJSON.LineString).coordinates as [number, number][] : [];
  const bbox = await bboxDe([z.id_zona], rol);
  const origen: [number, number] = linea[0] ?? (bbox ? [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2] : [-74.8, 10.96]);
  const features: GeoJSON.Feature[] = [{ type: 'Feature', properties: { tipo: 'origen' }, geometry: { type: 'Point', coordinates: origen } }];
  if (linea.length > 1) features.push({ type: 'Feature', properties: { tipo: 'cauce' }, geometry: { type: 'LineString', coordinates: linea } });

  let viviendas = z.inmuebles, personas = z.personas;
  const vul = z.personas_vulnerables_criticas;
  if (rol === 'funcionario') {
    const xs = (await api.inmuebles(rol, { zona: z.id_zona })).filter((x) => x.nivel === 'critico' || x.nivel === 'alto');
    const d = (x: { lon: number; lat: number }) => Math.hypot(x.lon - origen[0], x.lat - origen[1]);
    const max = Math.max(1e-9, ...xs.map(d));
    for (const x of xs) features.push({ type: 'Feature', properties: { tipo: 'expuesta', salto: Math.min(3, 1 + Math.floor((d(x) / max) * 3)), id: x.id_inmueble }, geometry: { type: 'Point', coordinates: [x.lon, x.lat] } });
    viviendas = xs.length; personas = xs.reduce((a, x) => a + x.num_personas, 0);
  }
  const medida = MEDIDA[z.medida_principal];
  return {
    geojson: { type: 'FeatureCollection', features }, bbox,
    datos: {
      viviendas_expuestas: viviendas, personas_expuestas: personas, vulnerables_expuestos: vul.menores_5 + vul.adultos_mayores + vul.discapacidad,
      fuera_de_la_zona: 0, historico: null, estimacion_local: true,
      corta_la_cadena: { medida: medida.nombre, descripcion: z.alerta_temprana?.accion ?? medida.descripcion, fuente: z.alerta_temprana?.fuente ?? 'Plan de prevención por zona' },
      supuestos: [
        'El agua sale por el inicio del cauce de la zona y avanza a lo largo de él.',
        'Se consideran expuestas las viviendas de la zona en riesgo alto o crítico; el orden de llegada se aproxima por la distancia al origen.',
        'No se modelan caudales, pendientes ni obras existentes.',
      ],
    },
  };
}
