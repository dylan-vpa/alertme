// Chat principal: tipos de las partes del stream (data-accion, data-tarjeta, data-fuentes), transporte hacia
// /api/chat y un enrutador de respaldo en el cliente que emite las mismas partes con la API REST existente,
// para que la demo funcione aunque /api/chat todavía no exista o falle.
import { DefaultChatTransport, type UIMessage } from 'ai';
import type { Indicadores, InmuebleRiesgo, Medida, Rol, ZonaPlan } from './types';
import { api, ErrorPermiso, streamIA, type RutaIA } from './api';
import { AMENAZA, MEDIDA, NIVEL, cop, n } from './dominio';

/* ---------- partes del stream ---------- */
export type BBox = [number, number, number, number];
export type Accion =
  | { tipo: 'filtrar'; amenaza?: string | null; zonas?: string[]; bbox?: BBox }
  | { tipo: 'inmueble'; id: string; lat: number; lon: number }
  | { tipo: 'zona'; id_zona: string; bbox?: BBox }
  | { tipo: 'general' }
  | { tipo: 'lluvia'; zonas_en_alerta: string[]; mm: number };

export interface ZonaResumen { id_zona: string; nombre_zona: string; criticos: number; inmuebles: number; personas: number; medida_principal: Medida; orden: number }
export interface LluviaZona { id_zona: string; nombre_zona: string; umbral: number | null; mm: number; pct_umbral: number | null; en_alerta: boolean }

export type Tarjeta =
  | { tipo: 'zonas'; datos: ZonaResumen[] }
  | { tipo: 'inmueble'; datos: InmuebleRiesgo }
  | { tipo: 'plan'; datos: ZonaPlan }
  | { tipo: 'indicadores'; datos: Indicadores }
  | { tipo: 'lluvia'; datos: LluviaZona[] }
  | { tipo: 'aviso_privacidad'; datos: { mensaje: string } };

export type Fuente = { n: number; fuente: string };
export type MensajeChat = UIMessage<never, { accion: Accion; tarjeta: Tarjeta; fuentes: Fuente[] | { fuentes: Fuente[] } }>;

// La tarjeta puede venir como {tipo, datos} o {tipo, data}; se normaliza.
export function normalizarTarjeta(t: unknown): Tarjeta | null {
  const o = t as { tipo?: string; datos?: unknown; data?: unknown } | null;
  if (!o?.tipo) return null;
  return { tipo: o.tipo, datos: o.datos ?? o.data } as Tarjeta;
}
export const listaFuentes = (f: unknown): Fuente[] => (Array.isArray(f) ? f : ((f as { fuentes?: Fuente[] })?.fuentes ?? []));

/* ---------- transporte con respaldo ---------- */
export function crearTransporte(rol: () => Rol) {
  return new DefaultChatTransport<MensajeChat>({
    api: '/api/chat',
    headers: () => ({ 'X-Rol': rol() }),
    fetch: (async (url: RequestInfo | URL, init?: RequestInit) => {
      try {
        const r = await fetch(url, init);
        const tipo = r.headers.get('content-type') ?? '';
        if (r.ok && (r.headers.get('x-vercel-ai-ui-message-stream') || tipo.includes('event-stream'))) return r;
        if (r.status === 403) return r;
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
      escribir({ type: 'start' });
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
      ? `Con ${n(mm)} mm/h, ${alerta.length} de ${datos.length} zonas superan su umbral de alerta. Allí viven ${n(personas)} personas. ${rol === 'funcionario' ? 'Puede simular la notificación a los hogares que dieron su consentimiento.' : 'La alcaldía avisa a los hogares que aceptaron recibir notificaciones.'}`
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
