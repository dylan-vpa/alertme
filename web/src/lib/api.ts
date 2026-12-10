// Capa de acceso a la API local (/api, proxy de Vite a :4321).
// Si la API no responde, cae a los mocks de src/mocks para que la demo nunca quede en blanco.
// Privacidad (Ley 1581): el rol público nunca pide ni carga inmuebles individuales, ni a la API ni a los mocks;
// su respaldo usa solo agregados por zona o barrio, el plan y los indicadores.
import { useSyncExternalStore } from 'react';
import type {
  Agregado, AlertaLluvia, Calidad, DatosAbiertos, Estado, EventoIA, Filtros, Indicadores, InmuebleDetalle, InmuebleRiesgo,
  DocKb, DocKbTexto, EstadoKb, ListaKb, RegistroKb, Modelo, Nivel, NuevaVisita, Rol, Servicios, Visita, VisitaPendiente, ZonaPlan, SerieAnual, Finanzas,
} from './types';
import { AMENAZA, MEDIDA, NIVEL, NIVELES, n } from './dominio';
import { avisarSesionVencida, cabecerasCsrf } from './sesion';

/* ---------- estado de la conexión (API real o respaldo) ---------- */
type Fuente = 'desconocida' | 'api' | 'respaldo';
let fuente: Fuente = 'desconocida';
const oyentes = new Set<() => void>();
function marcar(f: Fuente) { if (f !== fuente) { fuente = f; oyentes.forEach((o) => o()); } }
export function useFuente() {
  return useSyncExternalStore((cb) => { oyentes.add(cb); return () => oyentes.delete(cb); }, () => fuente);
}

/* ---------- mocks (se cargan bajo demanda, en su propio chunk) ---------- */
const mocks = {
  // Solo en desarrollo (npm run dev): el build de producción no incluye inmuebles individuales, porque cualquiera
  // podría descargar el archivo sin sesión. En producción, sin API, el respaldo de inmuebles queda vacío.
  inmuebles: (): Promise<InmuebleRiesgo[]> => import.meta.env.DEV
    ? import('../mocks/inmuebles.json').then((m) => m.default as unknown as InmuebleRiesgo[])
    : Promise.resolve([]),
  plan: () => import('../mocks/plan.json').then((m) => m.default as unknown as ZonaPlan[]),
  indicadores: () => import('../mocks/indicadores.json').then((m) => m.default as unknown as Indicadores),
  agregadosZona: () => import('../mocks/agregados-zona.json').then((m) => m.default as unknown as Agregado[]),
  agregadosBarrio: () => import('../mocks/agregados-barrio.json').then((m) => m.default as unknown as Agregado[]),
  zonas: () => import('../mocks/zonas.json').then((m) => m.default as unknown as GeoJSON.FeatureCollection),
  modelo: () => import('../mocks/modelo.json').then((m) => m.default as unknown as Modelo),
  lluvia: () => import('../mocks/lluvia.json').then((m) => m.default as unknown as { estaciones: { id: string; nombre: string; zonas: string[] }[]; horas: string[]; serie: Record<string, number[]> }),
};

const TIEMPO_MAX = 4000;

async function pedir<T>(ruta: string, rol: Rol, respaldo: () => Promise<T>, init?: RequestInit): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIEMPO_MAX);
  try {
    const r = await fetch(ruta, {
      ...init,
      signal: ctl.signal,
      headers: { 'X-Rol': rol, ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...(init?.method ? cabecerasCsrf() : {}), ...init?.headers },
    });
    if (r.status === 401) { avisarSesionVencida(); throw new ErrorPermiso(); } // sin respaldo: no se cargan mocks
    if (r.status === 403) throw new ErrorPermiso();
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) throw new Error(`HTTP ${r.status}`);
    const datos = (await r.json()) as T;
    marcar('api');
    return datos;
  } catch (e) {
    if (e instanceof ErrorPermiso) throw e;
    marcar('respaldo');
    return respaldo();
  } finally {
    clearTimeout(t);
  }
}

/** Sin respaldo: para escrituras (visitas). Lanza el mensaje del servidor si falla. */
async function pedirEstricto<T>(ruta: string, rol: Rol, init?: RequestInit): Promise<T> {
  const r = await fetch(ruta, { ...init, headers: { 'X-Rol': rol, ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...(init?.method ? cabecerasCsrf() : {}) } });
  if (r.status === 401) { avisarSesionVencida(); throw new ErrorPermiso(); }
  if (r.status === 403) throw new ErrorPermiso();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `HTTP ${r.status}`);
  return j as T;
}

const recorteCampo = (x: InmuebleRiesgo) => ({
  id_inmueble: x.id_inmueble, barrio: x.barrio, localidad: x.localidad, id_zona: x.id_zona, tipo_amenaza: x.tipo_amenaza, nivel_amenaza: x.nivel_amenaza,
  lat: x.lat, lon: x.lon, material_predominante: x.material_predominante, estado_estructural: x.estado_estructural,
  anio_construccion_aprox: x.anio_construccion_aprox, fecha_ultima_visita: x.fecha_ultima_visita,
  nivel: x.nivel, puntaje: x.puntaje, posicion: x.posicion, medida: x.medida, num_personas: x.num_personas,
  num_vulnerables: x.menores_5 + x.adultos_mayores + x.personas_discapacidad,
}) as unknown as InmuebleRiesgo;

export class ErrorPermiso extends Error { constructor() { super('Este rol no tiene permiso para ver ese dato.'); } }

/* ---------- endpoints ---------- */
export const api = {
  estado: (rol: Rol) =>
    pedir<Estado>('/api/estado', rol, async () => {
      const zonas = await mocks.agregadosZona();
      return { ia: { llm: false, embeddings: false }, datos: { inmuebles: zonas.reduce((a, z) => a + z.inmuebles, 0), zonas: zonas.length } };
    }),

  zonas: (rol: Rol) => pedir('/api/zonas', rol, mocks.zonas),
  indicadores: (rol: Rol) => pedir('/api/indicadores', rol, mocks.indicadores),
  serieAnual: (rol: Rol) => pedirEstricto<SerieAnual | null>('/api/indicadores/anual', rol),
  finanzas: (rol: Rol) => pedirEstricto<Finanzas>('/api/finanzas', rol),
  plan: (rol: Rol) => pedir('/api/plan', rol, mocks.plan),
  modelo: (rol: Rol) => pedir('/api/modelo', rol, mocks.modelo),

  agregados: (rol: Rol, por: 'barrio' | 'zona') =>
    pedir<unknown[]>(`/api/agregados?por=${por}`, rol, por === 'zona' ? mocks.agregadosZona : mocks.agregadosBarrio).then((xs) => xs.map(normalizarAgregado)),

  // Equipo de prevención: InmuebleRiesgo completo. Campo: solo datos físicos y conteos (el servidor recorta;
  // el respaldo local también recorta, para no cargar en memoria datos que ese rol no ve).
  inmuebles: (rol: Rol, f: Partial<Filtros> = {}) => {
    if (rol === 'publico') return Promise.reject(new ErrorPermiso());
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]);
    return pedir<InmuebleRiesgo[]>(`/api/inmuebles${q.size ? `?${q}` : ''}`, rol, async () => {
      const xs = filtrar(await mocks.inmuebles(), f);
      return rol === 'campo' ? xs.map(recorteCampo) : xs;
    });
  },

  calidad: (rol: Rol) => pedirEstricto<Calidad>('/api/calidad', rol),
  servicios: (rol: Rol) => pedirEstricto<Servicios>('/api/servicios', rol),
  datosAbiertos: (rol: Rol) => pedirEstricto<DatosAbiertos>('/api/datos-abiertos', rol),
  elegirInferencia: (rol: Rol, proveedor: 'local' | 'fabric') =>
    pedirEstricto<NonNullable<Servicios['ia']['inferencia']>>('/api/ia/proveedor', rol, { method: 'POST', body: JSON.stringify({ proveedor }) }),

  /* Base de conocimiento del chat (solo Prevención). Sin respaldo: si la API no está, se muestra el error. */
  kb: {
    listar: (rol: Rol) => pedirEstricto<ListaKb>('/api/kb', rol),
    estado: (rol: Rol) => pedirEstricto<EstadoKb>('/api/kb/estado', rol),
    obtener: (rol: Rol, id: string) => pedirEstricto<DocKbTexto>(`/api/kb/${encodeURIComponent(id)}`, rol),
    registro: (rol: Rol, id?: string) => pedirEstricto<{ registro: RegistroKb[] }>(`/api/kb/registro${id ? `?id=${encodeURIComponent(id)}` : ''}`, rol),
    crear: (rol: Rol, cuerpo: Partial<DocKb> & { texto?: string; archivo?: { nombre: string; base64: string } }) =>
      pedirEstricto<{ documento: DocKbTexto; indice: EstadoKb }>('/api/kb', rol, { method: 'POST', body: JSON.stringify(cuerpo) }),
    editar: (rol: Rol, id: string, cambios: Partial<DocKb> & { texto?: string }) =>
      pedirEstricto<{ documento: DocKbTexto; indice: EstadoKb }>(`/api/kb/${encodeURIComponent(id)}`, rol, { method: 'PUT', body: JSON.stringify(cambios) }),
    eliminar: (rol: Rol, id: string) =>
      pedirEstricto<{ eliminado: string; indice: EstadoKb }>(`/api/kb/${encodeURIComponent(id)}`, rol, { method: 'DELETE' }),
    reindexar: (rol: Rol) => pedirEstricto<EstadoKb>('/api/kb/reindexar', rol, { method: 'POST' }),
    /** Vista previa de la conversión a Markdown, sin guardar. */
    convertir: (rol: Rol, archivo: { nombre: string; base64: string }) =>
      pedirEstricto<{ markdown: string; titulo: string; formato: string; hojas?: number; nombre: string; bytes: number; caracteres: number; fragmentos: number; ocr?: { motor: string; ms: number | null; paginas: number; total?: number } }>(
        '/api/kb/convertir', rol, { method: 'POST', body: JSON.stringify({ archivo }) }),
  },

  visitasPendientes: (rol: Rol, zona?: string) =>
    pedirEstricto<VisitaPendiente[]>(`/api/visitas/pendientes${zona ? `?zona=${encodeURIComponent(zona)}` : ''}`, rol),
  registrarVisita: (rol: Rol, v: NuevaVisita) =>
    pedirEstricto<Visita>('/api/visitas', rol, { method: 'POST', body: JSON.stringify(v) }),

  inmueble: (rol: Rol, id: string) =>
    rol !== 'funcionario' ? Promise.reject(new ErrorPermiso()) : pedir<InmuebleDetalle>(`/api/inmuebles/${encodeURIComponent(id)}`, 'funcionario', async () => {
      const x = (await mocks.inmuebles()).find((i) => i.id_inmueble === id);
      if (!x) throw new Error('No existe el inmueble');
      return x;
    }),

  alertasLluvia: (rol: Rol, fechaHora: string) =>
    pedir<AlertaLluvia[]>(`/api/alertas/lluvia?fecha_hora=${encodeURIComponent(fechaHora)}`, rol, () => alertasDeRespaldo(fechaHora)),

  lluviaSerie: () => mocks.lluvia(),

};

/* ---------- streaming NDJSON de la IA local ---------- */
export type RutaIA = 'explicar' | 'plan-zona' | 'ficha-familia' | 'preguntar';

export async function streamIA(
  ruta: RutaIA, cuerpo: Record<string, string>, rol: Rol,
  alEvento: (e: EventoIA) => void, senal?: AbortSignal,
): Promise<'api' | 'respaldo'> {
  let recibioAlgo = false;
  try {
    const ctl = new AbortController();
    senal?.addEventListener('abort', () => ctl.abort());
    const espera = setTimeout(() => !recibioAlgo && ctl.abort(), 15000);
    const r = await fetch(`/api/ia/${ruta}`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'X-Rol': rol, ...cabecerasCsrf() },
      body: JSON.stringify(cuerpo),
    });
    if (r.status === 401) avisarSesionVencida();
    if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
    const lector = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let resto = '';
    for (;;) {
      const { value, done } = await lector.read();
      if (done) break;
      resto += value;
      const lineas = resto.split('\n');
      resto = lineas.pop() ?? '';
      for (const l of lineas) {
        if (!l.trim()) continue;
        try { const ev = JSON.parse(l) as EventoIA; recibioAlgo = true; clearTimeout(espera); alEvento(ev); } catch { /* línea parcial */ }
      }
    }
    if (resto.trim()) { try { alEvento(JSON.parse(resto) as EventoIA); } catch { /* nada */ } }
    clearTimeout(espera);
    if (!recibioAlgo) throw new Error('Respuesta vacía');
    marcar('api');
    return 'api';
  } catch (e) {
    if (senal?.aborted) return 'respaldo';
    if (recibioAlgo) { alEvento({ tipo: 'error', mensaje: 'Se cortó la conexión con la IA local.' }); return 'api'; }
    await textoDeRespaldo(ruta, cuerpo, rol, alEvento, senal);
    return 'respaldo';
  }
}

/* ---------- respaldo local (sin API) ---------- */
function filtrar(xs: InmuebleRiesgo[], f: Partial<Filtros>) {
  return xs.filter((x) =>
    (!f.localidad || x.localidad === f.localidad) && (!f.barrio || x.barrio === f.barrio) &&
    (!f.zona || x.id_zona === f.zona) && (!f.tipo || x.tipo_amenaza === f.tipo) && (!f.nivel || x.nivel === f.nivel));
}

// La API puede devolver por_nivel como números o como {inmuebles, personas}; se aceptan ambas formas.
function normalizarAgregado(a: unknown): Agregado {
  const o = a as Record<string, unknown>;
  const pn = (o.por_nivel ?? {}) as Record<string, unknown>;
  const por_nivel = Object.fromEntries(NIVELES.map((k) => {
    const v = pn[k];
    return [k, typeof v === 'number' ? v : Number((v as { inmuebles?: number } | undefined)?.inmuebles ?? 0)];
  })) as Record<Nivel, number>;
  return { clave: String(o.clave ?? ''), inmuebles: Number(o.inmuebles ?? 0), personas: Number(o.personas ?? 0), por_nivel };
}

async function alertasDeRespaldo(fechaHora: string): Promise<AlertaLluvia[]> {
  const [ll, plan] = await Promise.all([mocks.lluvia(), mocks.plan()]);
  const i = ll.horas.indexOf(fechaHora);
  return plan.map((z) => {
    const est = ll.estaciones.find((e) => e.zonas.includes(z.id_zona));
    const mm = est && i >= 0 ? ll.serie[est.id][i] : 0;
    // Respaldo sin API: la misma serie histórica del reto (no lluvia de ahora), marcada como tal.
    return { id_zona: z.id_zona, estacion: est?.nombre ?? '—', lluvia_mm_h: mm, umbral: z.umbral_lluvia_mm_h, en_alerta: z.umbral_lluvia_mm_h != null && mm >= z.umbral_lluvia_mm_h, fuente: 'historico_reto' as const, etiqueta_fuente: 'Histórico del reto (respaldo sin conexión)' };
  });
}

async function textoDeRespaldo(ruta: RutaIA, cuerpo: Record<string, string>, rol: Rol, alEvento: (e: EventoIA) => void, senal?: AbortSignal) {
  const t0 = performance.now();
  let texto = ruta === 'ficha-familia' ? '' : 'La IA local no está disponible en este momento. Este texto se arma con reglas a partir de los mismos datos del modelo.\n\n';
  if ((ruta === 'explicar' || ruta === 'ficha-familia') && rol === 'funcionario') {
    const x = (await mocks.inmuebles()).find((i) => i.id_inmueble === cuerpo.id_inmueble);
    if (x) {
      const top = x.contribuciones.slice(0, 3).map((c) => `${c.etiqueta.toLowerCase()} (${c.valor})`).join(', ');
      texto += ruta === 'explicar'
        ? `El inmueble ${x.id_inmueble} en ${x.barrio} obtiene ${x.puntaje} de 100 puntos y queda en nivel ${NIVEL[x.nivel].nombre.toLowerCase()} (puesto ${x.posicion}). Lo que más sube el puntaje: ${top}. La amenaza es de ${AMENAZA[x.tipo_amenaza]?.toLowerCase()} con nivel ${x.nivel_amenaza}. Viven ${x.num_personas} personas, ${x.menores_5} menores de 5 años y ${x.adultos_mayores} adultos mayores. La medida recomendada es ${MEDIDA[x.medida].nombre.toLowerCase()}: con ella el puntaje bajaría a ${x.puntaje_post} (nivel ${NIVEL[x.nivel_post].nombre.toLowerCase()}).`
        : `Su casa está en una zona donde puede haber ${AMENAZA[x.tipo_amenaza]?.toLowerCase()}. Según la revisión de la alcaldía, el riesgo de su vivienda es ${NIVEL[x.nivel].nombre.toLowerCase()}.\n\nQué vamos a hacer: ${MEDIDA[x.medida].descripcion}\n\nQué puede hacer su familia hoy:\n• Tener a mano documentos, linterna, agua y medicamentos en una bolsa cerrada.\n• Acordar un punto de encuentro fuera de la zona.\n• Si llueve fuerte o ve grietas nuevas, salga hacia un lugar alto y seguro y llame a la línea de emergencias 123.${x.menores_5 + x.adultos_mayores + x.personas_discapacidad > 0 ? '\n• En su hogar hay personas que necesitan ayuda para salir: decidan desde ya quién las acompaña.' : ''}`;
    }
  } else if (ruta === 'plan-zona') {
    const z = (await mocks.plan()).find((p) => p.id_zona === cuerpo.id_zona);
    if (z) texto += `La zona ${z.nombre_zona} va en el puesto ${z.orden} del plan porque tiene ${n(z.criticos)} inmuebles en nivel crítico y ${n(z.personas)} personas expuestas, entre ellas ${n(z.personas_vulnerables_criticas.menores_5)} menores de 5 años en viviendas críticas. La medida principal es ${MEDIDA[z.medida_principal].nombre.toLowerCase()}; con ella los críticos pasan de ${z.criticos} a ${z.criticos_post}. Regla aplicada: ${z.regla}.`;
  } else {
    texto += 'Pregunte por una zona o un barrio concreto para obtener una respuesta con cifras.';
  }
  alEvento({ tipo: 'fuentes', fuentes: [{ n: 1, fuente: 'Modelo de riesgo (datos locales)' }] });
  const partes = texto.match(/\S+\s*/g) ?? [];
  for (const p of partes) {
    if (senal?.aborted) return;
    alEvento({ tipo: 'texto', t: p });
    await new Promise((r) => setTimeout(r, 14));
  }
  alEvento({ tipo: 'fin', ms: Math.round(performance.now() - t0) });
}
