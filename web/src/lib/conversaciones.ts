// Historial de conversaciones del Asistente. Con sesión (o en modo demo) se guarda en el servidor
// (/api/conversaciones, por usuario o por rol); sin sesión, o si la API no responde, en este navegador.
// La primera vez migra el historial anterior (un chat por rol en localStorage, clave `chat:<rol>`).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MensajeChat } from './chat';
import type { PanelAbierto } from './paneles';
import type { Rol } from './types';
import { avisarSesionVencida, cabecerasCsrf, type Sesion } from './sesion';

export interface ConversacionMeta { id: string; titulo: string; fijada: boolean; creada_en: string; actualizada_en: string }
export interface Conversacion extends ConversacionMeta { mensajes: MensajeChat[]; paneles: PanelAbierto[] }
export type Cambios = Partial<Pick<Conversacion, 'titulo' | 'fijada' | 'mensajes' | 'paneles'>>;
export type Modo = 'servidor' | 'navegador';

const MAX_MENSAJES = 60;
const MAX_LOCALES = 40;

/** Título a partir del primer mensaje del usuario. */
export function tituloDe(ms: MensajeChat[]): string {
  const u = ms.find((m) => m.role === 'user');
  const t = (u?.parts ?? []).map((p) => (p.type === 'text' ? p.text : '')).join(' ').replace(/\s+/g, ' ').trim();
  if (!t) return 'Nueva conversación';
  return t.length > 60 ? `${t.slice(0, 57).trimEnd()}…` : t;
}

interface Almacen {
  listar(): Promise<ConversacionMeta[]>;
  obtener(id: string): Promise<Conversacion>;
  crear(c: Cambios): Promise<Conversacion>;
  actualizar(id: string, c: Cambios): Promise<Conversacion>;
  borrar(id: string): Promise<void>;
}

class ErrorApi extends Error { constructor(public status: number, m: string) { super(m); } }

function almacenServidor(rol: Rol): Almacen {
  const pedir = async <T,>(ruta: string, init: RequestInit = {}): Promise<T> => {
    const r = await fetch(ruta, {
      ...init, credentials: 'same-origin',
      headers: { 'X-Rol': rol, ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.method ? cabecerasCsrf() : {}) },
    });
    if (r.status === 401 && init.method) avisarSesionVencida();
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new ErrorApi(r.status, (j as { error?: string }).error ?? `HTTP ${r.status}`);
    return j as T;
  };
  const cuerpo = (c: Cambios) => JSON.stringify(c.mensajes ? { ...c, mensajes: c.mensajes.slice(-MAX_MENSAJES) } : c);
  return {
    listar: () => pedir<ConversacionMeta[]>('/api/conversaciones'),
    obtener: (id) => pedir<Conversacion>(`/api/conversaciones/${encodeURIComponent(id)}`),
    crear: (c) => pedir<Conversacion>('/api/conversaciones', { method: 'POST', body: cuerpo(c) }),
    actualizar: (id, c) => pedir<Conversacion>(`/api/conversaciones/${encodeURIComponent(id)}`, { method: 'PATCH', body: cuerpo(c) }),
    borrar: async (id) => { await pedir(`/api/conversaciones/${encodeURIComponent(id)}`, { method: 'DELETE' }); },
  };
}

function almacenNavegador(rol: Rol): Almacen {
  const clave = `conversaciones:${rol}`;
  const leer = (): Conversacion[] => { try { const j = JSON.parse(localStorage.getItem(clave) ?? '[]'); return Array.isArray(j) ? j : []; } catch { return []; } };
  const escribir = (l: Conversacion[]) => { try { localStorage.setItem(clave, JSON.stringify(l.slice(0, MAX_LOCALES))); } catch { /* cuota llena: sigue sin guardar */ } };
  const meta = ({ mensajes, paneles, ...m }: Conversacion): ConversacionMeta => m; // eslint-disable-line @typescript-eslint/no-unused-vars
  const buscar = (id: string) => { const c = leer().find((x) => x.id === id); if (!c) throw new ErrorApi(404, 'No existe esa conversación.'); return c; };
  return {
    listar: async () => leer().map(meta),
    obtener: async (id) => buscar(id),
    crear: async (c) => {
      const ahora = new Date().toISOString();
      const nueva: Conversacion = {
        id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        titulo: c.titulo?.trim() || 'Nueva conversación', fijada: false, creada_en: ahora, actualizada_en: ahora,
        mensajes: (c.mensajes ?? []).slice(-MAX_MENSAJES), paneles: c.paneles ?? [],
      };
      escribir([nueva, ...leer()]);
      return nueva;
    },
    actualizar: async (id, c) => {
      const l = leer();
      const i = l.findIndex((x) => x.id === id);
      if (i < 0) throw new ErrorApi(404, 'No existe esa conversación.');
      const x = { ...l[i], ...c, ...(c.mensajes ? { mensajes: c.mensajes.slice(-MAX_MENSAJES), actualizada_en: new Date().toISOString() } : {}) };
      l[i] = x;
      escribir(l);
      return x;
    },
    borrar: async (id) => { escribir(leer().filter((x) => x.id !== id)); },
  };
}

// Historial de antes (un solo chat por rol). Se pasa una vez a la primera conversación y se borra.
function historialAnterior(rol: Rol): MensajeChat[] {
  try { const j = JSON.parse(localStorage.getItem(`chat:${rol}`) ?? '[]'); return Array.isArray(j) ? j : []; } catch { return []; }
}

const migrando = new Set<Rol>(); // en desarrollo (StrictMode) el efecto corre dos veces: se migra una sola
const ordenar = (l: ConversacionMeta[]) => [...l].sort((a, b) => b.actualizada_en.localeCompare(a.actualizada_en));

/** Lista y operaciones del historial para el rol activo. */
export function useConversaciones(rol: Rol, sesion: Sesion | null) {
  const [lista, setLista] = useState<ConversacionMeta[]>([]);
  const [modo, setModo] = useState<Modo | null>(null);
  const almacen = useRef<Almacen | null>(null);
  const clave = sesion ? `${rol}:${sesion.usuario?.id ?? (sesion.demo ? 'demo' : 'anonimo')}` : null;

  useEffect(() => {
    if (!sesion) return;
    let vivo = true;
    setModo(null); setLista([]);
    (async () => {
      let a: Almacen = almacenNavegador(rol), m: Modo = 'navegador';
      if (sesion.autenticado || sesion.demo) {
        const s = almacenServidor(rol);
        try { await s.listar(); a = s; m = 'servidor'; } catch { /* sin API o sin permiso: queda en el navegador */ }
      }
      const viejo = historialAnterior(rol);
      if (viejo.length && !migrando.has(rol)) {
        migrando.add(rol);
        try { await a.crear({ titulo: tituloDe(viejo), mensajes: viejo }); localStorage.removeItem(`chat:${rol}`); } catch { /* se intenta la próxima vez */ }
      }
      const l = await a.listar().catch(() => []);
      if (!vivo) return;
      almacen.current = a; setModo(m); setLista(ordenar(l));
    })();
    return () => { vivo = false; };
  }, [clave]); // eslint-disable-line react-hooks/exhaustive-deps

  const conAlmacen = useCallback(<T,>(f: (a: Almacen) => Promise<T>) => {
    const a = almacen.current;
    return a ? f(a) : Promise.reject(new Error('Historial no listo'));
  }, []);

  const subir = (c: Conversacion) => setLista((l) => ordenar([meta(c), ...l.filter((x) => x.id !== c.id)]));
  const meta = ({ id, titulo, fijada, creada_en, actualizada_en }: Conversacion): ConversacionMeta => ({ id, titulo, fijada, creada_en, actualizada_en });

  return {
    lista, modo, listo: modo != null,
    obtener: useCallback((id: string) => conAlmacen((a) => a.obtener(id)), [conAlmacen]),
    crear: useCallback(async (c: Cambios) => { const x = await conAlmacen((a) => a.crear(c)); subir(x); return x; }, [conAlmacen]),
    actualizar: useCallback(async (id: string, c: Cambios) => {
      // Renombrar y fijar se ven de inmediato.
      if (c.titulo != null || c.fijada != null) setLista((l) => l.map((x) => (x.id === id ? { ...x, ...(c.titulo != null ? { titulo: c.titulo } : {}), ...(c.fijada != null ? { fijada: c.fijada } : {}) } : x)));
      const x = await conAlmacen((a) => a.actualizar(id, c)); subir(x); return x;
    }, [conAlmacen]),
    borrar: useCallback(async (id: string) => { await conAlmacen((a) => a.borrar(id)); setLista((l) => l.filter((x) => x.id !== id)); }, [conAlmacen]),
  };
}
export type Historial = ReturnType<typeof useConversaciones>;

/** Grupos por fecha, como en ChatGPT: Fijadas, Hoy, Ayer, Últimos 7 días, Últimos 30 días y Anteriores. */
export function agruparPorFecha(l: ConversacionMeta[], ahora = new Date()) {
  const dia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const hoy = dia(ahora), D = 86400000;
  const grupos: { titulo: string; items: ConversacionMeta[] }[] = [
    { titulo: 'Fijadas', items: [] }, { titulo: 'Hoy', items: [] }, { titulo: 'Ayer', items: [] },
    { titulo: 'Últimos 7 días', items: [] }, { titulo: 'Últimos 30 días', items: [] }, { titulo: 'Anteriores', items: [] },
  ];
  for (const c of l) {
    if (c.fijada) { grupos[0].items.push(c); continue; }
    const t = dia(new Date(c.actualizada_en));
    const i = t >= hoy ? 1 : t >= hoy - D ? 2 : t >= hoy - 7 * D ? 3 : t >= hoy - 30 * D ? 4 : 5;
    grupos[i].items.push(c);
  }
  return grupos.filter((g) => g.items.length);
}
