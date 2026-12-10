// Paneles del Asistente como ventanas flotantes (escritorio y tablet): varias abiertas a la vez sobre el chat y el
// mapa, sin bloquearlos. Cada ventana se mueve arrastrando su barra de título (o con el botón de mover y las flechas),
// cambia de tamaño desde sus bordes (o con el botón de tamaño y las flechas), se minimiza, se maximiza y recuerda su
// posición y tamaño en este navegador. La que se toca pasa al frente. Esc cierra la ventana donde está el foco.
// En el celular siguen siendo un sheet inferior a pantalla completa, con pestañas.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as KE, type PointerEvent as PE } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Copy, GripHorizontal, Maximize2, Minus, MoveDiagonal2, X } from 'lucide-react';
import { panelPorId, puedeVer, type DefPanel, type PanelAbierto, type ParamsPanel, type PropsPanel } from '@/lib/paneles';
import type { Rol } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { Button } from '../ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet';

/** Estado de los paneles abiertos (va en el espacio del Asistente y se guarda con la conversación). */
export function usePanelesAbiertos() {
  const [abiertos, setAbiertos] = useState<PanelAbierto[]>([]);
  // Orden de apilado: el último está al frente.
  const [pila, setPila] = useState<string[]>([]);
  const [minimizadas, setMinimizadas] = useState<string[]>([]);
  const [pedidoFoco, setPedidoFoco] = useState(0);
  const retorno = useRef<HTMLElement | null>(null);
  const ref = useRef({ pila, minimizadas });
  ref.current = { pila, minimizadas };

  const alFrente = useCallback((id: string) => {
    setPila((p) => (p[p.length - 1] === id ? p : [...p.filter((x) => x !== id), id]));
    setMinimizadas((m) => (m.includes(id) ? m.filter((x) => x !== id) : m));
  }, []);

  const abrir = useCallback((id: string, params: ParamsPanel = {}, { enfocar = true }: { enfocar?: boolean } = {}) => {
    if (!panelPorId(id) || panelPorId(id)?.accion) return;
    const el = document.activeElement;
    if (enfocar && el instanceof HTMLElement && !el.closest('[data-paneles]')) retorno.current = el;
    setAbiertos((l) => (l.some((x) => x.id === id) ? l.map((x) => (x.id === id ? { id, params } : x)) : [...l, { id, params }]));
    alFrente(id);
    if (enfocar) setPedidoFoco((n) => n + 1);
  }, [alFrente]);

  const devolverFoco = () => requestAnimationFrame(() => {
    const r = retorno.current;
    (r?.isConnected ? r : document.querySelector<HTMLElement>('textarea[aria-label="Mensaje para el asistente"]'))?.focus();
  });
  /** Tras cerrar o minimizar `id`: el foco pasa a la ventana que queda al frente o, si no queda ninguna, a quien la abrió. */
  const focoTras = (id: string) => {
    const { pila: p, minimizadas: m } = ref.current;
    if (p.some((x) => x !== id && !m.includes(x))) setPedidoFoco((n) => n + 1); else devolverFoco();
  };

  const cerrar = useCallback((id: string) => {
    focoTras(id);
    setAbiertos((l) => l.filter((x) => x.id !== id));
    setMinimizadas((m) => m.filter((x) => x !== id));
    setPila((p) => p.filter((x) => x !== id));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cerrarTodos = useCallback(() => { setAbiertos([]); setPila([]); setMinimizadas([]); devolverFoco(); }, []);
  const minimizar = useCallback((id: string) => {
    focoTras(id);
    setMinimizadas((m) => (m.includes(id) ? m : [...m, id]));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Minimiza todas (en el celular: cerrar el sheet). */
  const ocultar = useCallback(() => { setMinimizadas(ref.current.pila); devolverFoco(); }, []);
  const mostrar = useCallback(() => { setMinimizadas([]); setPedidoFoco((n) => n + 1); }, []);
  const restaurarVentana = useCallback((id: string) => { alFrente(id); setPedidoFoco((n) => n + 1); }, [alFrente]);

  /** Al cambiar de conversación: abre los paneles que tenía, sin mover el foco. */
  const restaurar = useCallback((l: PanelAbierto[]) => {
    const validos = l.filter((x) => panelPorId(x.id) && !panelPorId(x.id)?.accion);
    setAbiertos(validos); setPila(validos.map((x) => x.id));
    // En el celular (sheet a pantalla completa) quedan minimizados: no salta un panel encima del chat.
    setMinimizadas(window.innerWidth < 768 ? validos.map((x) => x.id) : []);
  }, []);

  const visibles = pila.filter((x) => !minimizadas.includes(x));
  const activo = visibles[visibles.length - 1] ?? null;
  const oculto = abiertos.length > 0 && visibles.length === 0;

  return { abiertos, pila, activo, setActivo: alFrente, abrir, cerrar, cerrarTodos, restaurar, pedidoFoco, minimizadas, minimizar, restaurarVentana, oculto, ocultar, mostrar };
}
export type EstadoPaneles = ReturnType<typeof usePanelesAbiertos>;

/* ---------- posición y tamaño de cada ventana (por panel, en localStorage) ---------- */
type Geo = { x: number; y: number; w: number; h: number; max?: boolean };
const LLAVE_GEO = 'tp:ventana';
const MIN_W = 320, MIN_H = 220, MARGEN = 12, CASCADA = 28;
let geos: Record<string, Geo> = {};
const oyentes = new Set<() => void>();
const leerGeo = (id: string): Geo | null => {
  try {
    const g = JSON.parse(localStorage.getItem(`${LLAVE_GEO}:${id}`) ?? 'null');
    return g && [g.x, g.y, g.w, g.h].every(Number.isFinite) ? g : null;
  } catch { return null; }
};
function useGeos() {
  useSyncExternalStore((cb) => { oyentes.add(cb); return () => { oyentes.delete(cb); }; }, () => geos);
  return useCallback((id: string, g: Geo, guardar = true) => {
    geos = { ...geos, [id]: g }; oyentes.forEach((o) => o());
    if (guardar) try { localStorage.setItem(`${LLAVE_GEO}:${id}`, JSON.stringify({ ...g, x: Math.round(g.x), y: Math.round(g.y), w: Math.round(g.w), h: Math.round(g.h) })); } catch { /* sin almacenamiento */ }
  }, []);
}
/** Ventana nueva: las laterales a la derecha y en cascada; las amplias (traen su propio mapa) casi a pantalla completa. */
function geoPorDefecto(def: DefPanel, i: number, cw: number, ch: number): Geo {
  if (def.tamano === 'amplio') return { x: MARGEN, y: MARGEN, w: cw - MARGEN * 2, h: ch - MARGEN * 2 };
  const w = Math.min(520, Math.max(MIN_W, cw * 0.45), cw - MARGEN * 2), d = (Math.max(0, i) % 6) * CASCADA;
  return { x: cw - w - MARGEN - d, y: MARGEN + d, w, h: Math.min(ch - MARGEN * 2 - d, 900) };
}
/** Siempre dentro del área de trabajo y con un tamaño mínimo. */
function limitar(g: Geo, cw: number, ch: number): Geo {
  const w = Math.max(Math.min(MIN_W, cw), Math.min(g.w, cw));
  const h = Math.max(Math.min(MIN_H, ch), Math.min(g.h, ch));
  return { ...g, w, h, x: Math.max(0, Math.min(g.x, cw - w)), y: Math.max(0, Math.min(g.y, ch - h)) };
}

const tituloDe = (def: DefPanel, params: ParamsPanel) => (typeof params.zona === 'string' ? `${def.titulo} · ${params.zona}` : def.titulo);
type Item = { a: PanelAbierto; def: DefPanel };

export function PanelesFlotantes({ p, rol, base }: { p: EstadoPaneles; rol: Rol; base: Omit<PropsPanel, 'params'> }) {
  const movil = useIsMobile();
  const lista = p.abiertos.map((a) => ({ a, def: panelPorId(a.id) })).filter((x): x is Item => !!x.def && puedeVer(rol, x.def.id));
  if (!lista.length) return null;
  return movil ? <PanelesMovil p={p} lista={lista} base={base} /> : <Escritorio p={p} lista={lista} base={base} />;
}

function Escritorio({ p, lista, base }: { p: EstadoPaneles; lista: Item[]; base: Omit<PropsPanel, 'params'> }) {
  const capa = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<{ w: number; h: number } | null>(null);
  const fijar = useGeos();
  useEffect(() => {
    const el = capa.current;
    if (!el) return;
    const medir = () => setArea({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(medir);
    ro.observe(el); medir();
    return () => ro.disconnect();
  }, []);

  // Foco a la ventana del frente cuando se abre desde un botón, la paleta o una tarjeta.
  useEffect(() => {
    if (!p.pedidoFoco || !p.activo) return;
    const t = setTimeout(() => document.getElementById(`ventana-${p.activo}`)?.focus({ preventScroll: true }), 60);
    return () => clearTimeout(t);
  }, [p.pedidoFoco]); // eslint-disable-line react-hooks/exhaustive-deps

  // Esc con el foco en el mapa o en ningún lado cierra la ventana del frente.
  useEffect(() => {
    if (!p.activo) return;
    const f = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const el = document.activeElement;
      if (el === document.body || el?.closest('.maplibregl-map')) { e.preventDefault(); p.cerrar(p.activo!); }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [p.activo, p.cerrar]); // eslint-disable-line react-hooks/exhaustive-deps

  const geoDe = (id: string, def: DefPanel, a: { w: number; h: number }) => {
    // Sin posición guardada: se fija una por defecto para esta sesión (no salta al abrir o cerrar otras).
    if (!geos[id]) geos[id] = leerGeo(id) ?? geoPorDefecto(def, p.abiertos.findIndex((x) => x.id === id), a.w, a.h);
    return geos[id];
  };
  const minimizadas = lista.filter((x) => p.minimizadas.includes(x.a.id));

  return (
    <div ref={capa} data-paneles className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
      <AnimatePresence>
        {area && lista.filter((x) => !p.minimizadas.includes(x.a.id)).map(({ a, def }) => (
          <Ventana key={a.id} id={a.id} def={def} params={a.params} base={base} p={p}
            geo={geoDe(a.id, def, area)} area={area} z={p.pila.indexOf(a.id) + 1} alFrente={a.id === p.activo}
            fijar={(g, guardar) => fijar(a.id, g, guardar)} />
        ))}
      </AnimatePresence>
      {minimizadas.length > 0 && (
        <nav aria-label="Ventanas minimizadas"
          className="pointer-events-auto absolute bottom-3 left-1/2 z-[60] flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 gap-1 overflow-x-auto rounded-full border bg-background/95 p-1 shadow-lg backdrop-blur animate-in fade-in-0 slide-in-from-bottom-2">
          {minimizadas.map(({ a, def }) => (
            <Button key={a.id} variant="ghost" size="sm" onClick={() => p.restaurarVentana(a.id)} aria-label={`Restaurar «${tituloDe(def, a.params)}»`}
              className="h-8 shrink-0 gap-1.5 rounded-full px-3">
              <def.icono aria-hidden /> <span className="max-w-40 truncate">{tituloDe(def, a.params)}</span>
            </Button>
          ))}
        </nav>
      )}
    </div>
  );
}

type Borde = { x?: -1 | 1; y?: 1 };
const PASO = 24, PASO_LARGO = 80;
const BORDES: [string, Borde][] = [
  ['left-0 top-10 bottom-3 w-1.5 cursor-ew-resize', { x: -1 }],
  ['right-0 top-10 bottom-3 w-1.5 cursor-ew-resize', { x: 1 }],
  ['bottom-0 left-3 right-5 h-1.5 cursor-ns-resize', { y: 1 }],
];

function Ventana({ id, def, params, base, p, geo, area, z, alFrente, fijar }: {
  id: string; def: DefPanel; params: ParamsPanel; base: Omit<PropsPanel, 'params'>; p: EstadoPaneles;
  geo: Geo; area: { w: number; h: number }; z: number; alFrente: boolean; fijar: (g: Geo, guardar?: boolean) => void;
}) {
  const reducido = useReducedMotion();
  const titulo = tituloDe(def, params);
  const C = def.componente;
  const g = geo.max ? { x: 0, y: 0, w: area.w, h: area.h } : limitar(geo, area.w, area.h);
  const normal = () => limitar({ ...geo, max: false }, area.w, area.h);
  const arrastre = useRef<{ x: number; y: number; g: Geo; borde: Borde | null } | null>(null);
  const [activa, setActiva] = useState<'mover' | 'tamano' | null>(null);

  const empezar = (e: PE<HTMLElement>, borde: Borde | null) => {
    if (e.button !== 0 || (!borde && (e.target as HTMLElement).closest('button'))) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    // Arrastrar una ventana maximizada la restaura bajo el puntero.
    const n = normal();
    const desde = geo.max ? { ...n, x: Math.max(0, Math.min(area.w - n.w, e.clientX - e.currentTarget.getBoundingClientRect().left - n.w / 2)), y: 0 } : g;
    arrastre.current = { x: e.clientX, y: e.clientY, g: desde, borde };
    setActiva(borde ? 'tamano' : 'mover');
  };
  const mover = (e: PE<HTMLElement>) => {
    const a = arrastre.current;
    if (!a) return;
    const dx = e.clientX - a.x, dy = e.clientY - a.y;
    const n: Geo = { ...a.g, max: false };
    if (!a.borde) { n.x += dx; n.y += dy; }
    if (a.borde?.x === 1) n.w = a.g.w + dx;
    if (a.borde?.x === -1) { n.w = Math.max(MIN_W, a.g.w - dx); n.x = a.g.x + a.g.w - n.w; }
    if (a.borde?.y === 1) n.h = a.g.h + dy;
    fijar(limitar(n, area.w, area.h), false);
  };
  const soltar = () => {
    if (!arrastre.current) return;
    arrastre.current = null; setActiva(null);
    fijar(geos[id] ?? g);
  };
  const alternarMax = () => fijar({ ...normal(), max: !geo.max });

  // Teclado: flechas sobre el botón de mover o el de tamaño (Mayús para pasos largos).
  const teclas = (modo: 'mover' | 'tamano') => (e: KE<HTMLButtonElement>) => {
    const d = e.shiftKey ? PASO_LARGO : PASO;
    const dx = e.key === 'ArrowRight' ? d : e.key === 'ArrowLeft' ? -d : 0;
    const dy = e.key === 'ArrowDown' ? d : e.key === 'ArrowUp' ? -d : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    const b = normal();
    fijar(limitar(modo === 'mover' ? { ...b, x: b.x + dx, y: b.y + dy } : { ...b, w: b.w + dx, h: b.h + dy }, area.w, area.h));
  };
  const eventos = { onPointerMove: mover, onPointerUp: soltar, onPointerCancel: soltar };

  return (
    <motion.section id={`ventana-${id}`} data-ventana={id} role="dialog" aria-modal="false" aria-labelledby={`ventana-t-${id}`} tabIndex={-1}
      initial={reducido ? { opacity: 0 } : { opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }}
      exit={reducido ? { opacity: 0 } : { opacity: 0, scale: 0.97 }} transition={{ duration: reducido ? 0.1 : 0.16 }}
      onPointerDownCapture={() => { if (!alFrente) p.setActivo(id); }}
      onFocusCapture={() => { if (!alFrente) p.setActivo(id); }}
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); p.cerrar(id); } }}
      style={{ left: g.x, top: g.y, width: g.w, height: g.h, zIndex: z }}
      className={cn('pointer-events-auto absolute flex flex-col overflow-hidden border bg-background outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        geo.max ? 'rounded-none' : 'rounded-xl', alFrente ? 'shadow-2xl' : 'shadow-lg', activa && 'select-none')}>
      {/* Barra de título: se arrastra para mover; doble clic maximiza o restaura. */}
      <div onPointerDown={(e) => empezar(e, null)} {...eventos}
        onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('button')) alternarMax(); }}
        className={cn('flex shrink-0 touch-none items-center gap-1 border-b p-1', activa === 'mover' ? 'cursor-grabbing' : 'cursor-grab', alFrente ? 'bg-muted/70' : 'bg-muted/30')}>
        <Button variant="ghost" size="icon-sm" onKeyDown={teclas('mover')} aria-label={`Mover «${titulo}» con las flechas`} title="Arrastre la barra para mover (o use las flechas aquí)"
          className="text-muted-foreground"><GripHorizontal /></Button>
        <def.icono className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span id={`ventana-t-${id}`} className="min-w-0 flex-1 truncate px-1 text-sm font-medium">{titulo}</span>
        <Button variant="ghost" size="icon-sm" onClick={() => p.minimizar(id)} aria-label={`Minimizar «${titulo}»`} title="Minimizar"><Minus /></Button>
        <Button variant="ghost" size="icon-sm" onClick={alternarMax} aria-label={geo.max ? `Restaurar el tamaño de «${titulo}»` : `Maximizar «${titulo}»`} title={geo.max ? 'Restaurar tamaño' : 'Maximizar'}>
          {geo.max ? <Copy /> : <Maximize2 />}
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => p.cerrar(id)} aria-label={`Cerrar «${titulo}»`} title="Cerrar (Esc)"><X /></Button>
      </div>
      <div className="relative min-h-0 flex-1 @container">
        {/* Cada ventana se desplaza por su cuenta (el contenido largo no se corta). */}
        <div className="scroll-fino absolute inset-0 overflow-y-auto overscroll-contain"><C {...base} params={params} /></div>
      </div>
      {!geo.max && (
        <>
          {/* Bordes para cambiar el tamaño (izquierdo, derecho e inferior) y la esquina, que también va con teclado. */}
          {BORDES.map(([c, b]) => <div key={c} aria-hidden onPointerDown={(e) => empezar(e, b)} {...eventos} className={cn('absolute z-10 touch-none', c)} />)}
          <button type="button" onPointerDown={(e) => empezar(e, { x: 1, y: 1 })} {...eventos}
            onKeyDown={teclas('tamano')} aria-label={`Cambiar el tamaño de «${titulo}» con las flechas`} title="Arrastre para cambiar el tamaño (o use las flechas aquí)"
            className="absolute right-0 bottom-0 z-10 flex size-5 cursor-nwse-resize touch-none items-end justify-end rounded-tl-md p-0.5 text-muted-foreground/70 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
            <MoveDiagonal2 className="size-3" aria-hidden />
          </button>
        </>
      )}
    </motion.section>
  );
}

/* ---------- celular: sheet inferior con pestañas ---------- */
function PanelesMovil({ p, lista, base }: { p: EstadoPaneles; lista: Item[]; base: Omit<PropsPanel, 'params'> }) {
  const activo = lista.find((x) => x.a.id === p.activo);
  useEffect(() => {
    if (!p.pedidoFoco || !p.activo) return;
    const t = setTimeout(() => document.getElementById(`pestana-${p.activo}`)?.focus(), 60);
    return () => clearTimeout(t);
  }, [p.pedidoFoco]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!activo) {
    const Icono = lista[lista.length - 1].def.icono;
    return (
      <Button variant="secondary" onClick={p.mostrar} aria-label={`Mostrar las vistas abiertas (${lista.length})`}
        className="absolute bottom-3 left-1/2 z-30 h-10 -translate-x-1/2 gap-2 rounded-full border bg-background/95 px-4 shadow-lg animate-in fade-in-0 slide-in-from-bottom-2">
        <Icono aria-hidden /> Vistas abiertas <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{lista.length}</span>
      </Button>
    );
  }
  const teclas = (e: KE<HTMLButtonElement>) => {
    const i = lista.findIndex((x) => x.a.id === activo.a.id);
    const j = e.key === 'ArrowRight' ? (i + 1) % lista.length : e.key === 'ArrowLeft' ? (i - 1 + lista.length) % lista.length : e.key === 'Home' ? 0 : e.key === 'End' ? lista.length - 1 : -1;
    if (j < 0) { if (e.key === 'Delete') { e.preventDefault(); p.cerrar(activo.a.id); } return; }
    e.preventDefault();
    p.setActivo(lista[j].a.id);
    requestAnimationFrame(() => document.getElementById(`pestana-${lista[j].a.id}`)?.focus());
  };
  return (
    // Deslizar hacia abajo o tocar fuera minimiza; Esc o la X cierran el panel activo.
    <Sheet open onOpenChange={(o) => { if (!o) p.ocultar(); }}>
      <SheetContent side="bottom" showCloseButton={false} data-paneles onEscapeKeyDown={(e) => { e.preventDefault(); p.cerrar(activo.a.id); }} onCloseAutoFocus={(e) => e.preventDefault()}
        className="gap-0 overflow-hidden rounded-t-2xl p-0 data-[side=bottom]:h-[92dvh]">
        <SheetTitle className="sr-only">Paneles</SheetTitle>
        <SheetDescription className="sr-only">Vistas abiertas desde el Asistente</SheetDescription>
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" aria-hidden />
        <div className="flex shrink-0 items-center gap-1 border-b px-1.5 py-1.5">
          <div role="tablist" aria-label="Paneles abiertos" className="scroll-fino flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {lista.map(({ a, def }) => {
              const sel = a.id === activo.a.id;
              const titulo = tituloDe(def, a.params);
              return (
                <div key={a.id} className={cn('flex shrink-0 items-center rounded-lg', sel ? 'bg-muted text-foreground' : 'text-muted-foreground')}>
                  <button id={`pestana-${a.id}`} role="tab" type="button" aria-selected={sel} aria-controls={`panel-${a.id}`} tabIndex={sel ? 0 : -1}
                    onClick={() => p.setActivo(a.id)} onKeyDown={teclas}
                    className="flex h-9 items-center gap-1.5 rounded-lg pr-1 pl-2.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                    <def.icono className="size-4 shrink-0" aria-hidden /> <span className="max-w-44 truncate">{titulo}</span>
                  </button>
                  <button type="button" onClick={() => p.cerrar(a.id)} aria-label={`Cerrar ${titulo}`}
                    className="mr-0.5 flex size-7 items-center justify-center rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                    <X className="size-3.5" aria-hidden />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        <div className="relative min-h-0 flex-1 @container">
          {lista.map(({ a, def }) => (
            <div key={a.id} id={`panel-${a.id}`} role="tabpanel" aria-labelledby={`pestana-${a.id}`} hidden={a.id !== activo.a.id} className="scroll-fino absolute inset-0 overflow-y-auto overscroll-contain">
              <def.componente {...base} params={a.params} />
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
