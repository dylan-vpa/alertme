// Paneles sobre el mapa del Asistente. Tres presentaciones:
//  · lateral (escritorio): tarjeta flotante a la derecha del mapa, redimensionable; no es modal (el mapa y el chat
//    siguen usables). Esc cierra el panel activo; el foco vuelve a quien lo abrió.
//  · amplio (escritorio): ventana grande y modal para las vistas que traen su propio mapa; foco atrapado.
//  · celular: sheet inferior a pantalla completa, modal.
// Varios paneles abiertos se muestran como pestañas.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent as KE } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { Maximize2, Minimize2, PanelRightClose, X } from 'lucide-react';
import { panelPorId, puedeVer, type DefPanel, type PanelAbierto, type ParamsPanel, type PropsPanel } from '@/lib/paneles';
import type { Rol } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { Button } from '../ui/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../ui/sheet';

export type Tamano = 'lateral' | 'amplio';
const ANCHO_POR_DEFECTO = 520, ANCHO_MIN = 360;
const LLAVE_ANCHO = 'tp:ancho-panel-flotante';

/** Estado de los paneles abiertos (va en el espacio del Asistente y se guarda con la conversación). */
export function usePanelesAbiertos() {
  const [abiertos, setAbiertos] = useState<PanelAbierto[]>([]);
  const [activo, setActivo] = useState<string | null>(null);
  const [tamanos, setTamanos] = useState<Record<string, Tamano>>({});
  const [pedidoFoco, setPedidoFoco] = useState(0);
  // Minimizados: siguen abiertos pero no se muestran (botón «Vistas abiertas» sobre el mapa).
  const [oculto, setOculto] = useState(false);
  const retorno = useRef<HTMLElement | null>(null);

  const abrir = useCallback((id: string, params: ParamsPanel = {}, { enfocar = true }: { enfocar?: boolean } = {}) => {
    if (!panelPorId(id)) return;
    const el = document.activeElement;
    if (enfocar && el instanceof HTMLElement && !el.closest('[data-paneles]')) retorno.current = el;
    setAbiertos((l) => (l.some((x) => x.id === id) ? l.map((x) => (x.id === id ? { id, params } : x)) : [...l, { id, params }]));
    setActivo(id); setOculto(false);
    if (enfocar) setPedidoFoco((n) => n + 1);
  }, []);

  const devolverFoco = () => requestAnimationFrame(() => {
    const r = retorno.current;
    (r?.isConnected ? r : document.querySelector<HTMLElement>('textarea[aria-label="Mensaje para el asistente"]'))?.focus();
  });

  const cerrar = useCallback((id: string) => {
    setAbiertos((l) => {
      const i = l.findIndex((x) => x.id === id);
      const resto = l.filter((x) => x.id !== id);
      setActivo((a) => (a !== id ? a : (resto[i] ?? resto[i - 1])?.id ?? null));
      // Quedan otros: el foco pasa a la pestaña activa. Era el último: vuelve a quien lo abrió (o al campo del chat).
      if (!resto.length) devolverFoco(); else if (document.activeElement?.closest('[data-paneles]') || document.activeElement === document.body) setPedidoFoco((n) => n + 1);
      return resto;
    });
  }, []);

  const cerrarTodos = useCallback(() => { setAbiertos([]); setActivo(null); setOculto(false); devolverFoco(); }, []);
  const ocultar = useCallback(() => { setOculto(true); devolverFoco(); }, []);
  const mostrar = useCallback(() => { setOculto(false); setPedidoFoco((n) => n + 1); }, []);
  /** Al cambiar de conversación: abre los paneles que tenía, sin mover el foco. */
  const restaurar = useCallback((l: PanelAbierto[]) => {
    const validos = l.filter((x) => panelPorId(x.id));
    // Activa el último panel lateral: al volver a una conversación no salta una ventana modal.
    const lateral = [...validos].reverse().find((x) => (panelPorId(x.id)?.tamano ?? 'lateral') === 'lateral');
    setAbiertos(validos); setActivo((lateral ?? validos[validos.length - 1])?.id ?? null); setTamanos({});
    // En el celular (sheet a pantalla completa) o si solo hay vistas amplias, quedan minimizados: no salta un modal.
    setOculto(validos.length > 0 && (window.innerWidth < 768 || !lateral));
  }, []);

  return { abiertos, activo, setActivo, abrir, cerrar, cerrarTodos, restaurar, tamanos, setTamanos, pedidoFoco, oculto, ocultar, mostrar };
}
export type EstadoPaneles = ReturnType<typeof usePanelesAbiertos>;

// Ancho del panel lateral: compartido entre el panel y el mapa (que deja libre ese espacio al encuadrar).
let anchoGuardado = (() => { try { const v = Number(localStorage.getItem(LLAVE_ANCHO)); return v >= ANCHO_MIN ? v : ANCHO_POR_DEFECTO; } catch { return ANCHO_POR_DEFECTO; } })();
const oyentesAncho = new Set<() => void>();
function useAnchoFlotante() {
  const ancho = useSyncExternalStore((cb) => { oyentesAncho.add(cb); return () => { oyentesAncho.delete(cb); }; }, () => anchoGuardado);
  const fijar = useCallback((v: number) => {
    anchoGuardado = v; oyentesAncho.forEach((o) => o());
    try { localStorage.setItem(LLAVE_ANCHO, String(Math.round(v))); } catch { /* sin almacenamiento */ }
  }, []);
  return { ancho, fijar };
}

const tituloDe = (def: DefPanel, params: ParamsPanel) => (typeof params.zona === 'string' ? `${def.titulo} · ${params.zona}` : def.titulo);

/** Ancho que tapa el panel lateral sobre el mapa (para que los encuadres lo dejen libre). */
export function useRellenoPaneles(p: EstadoPaneles, rol: Rol) {
  const movil = useIsMobile();
  const { ancho } = useAnchoFlotante();
  const activo = p.activo ? panelPorId(p.activo) : undefined;
  const tamano = activo ? (p.tamanos[activo.id] ?? activo.tamano ?? 'lateral') : null;
  return !movil && !p.oculto && activo && puedeVer(rol, activo.id) && tamano === 'lateral' ? ancho + 12 : 0;
}

export function PanelesFlotantes({ p, rol, base, contenedor }: {
  p: EstadoPaneles; rol: Rol;
  base: Omit<PropsPanel, 'params'>;
  /** Elemento del mapa: limita el ancho del panel lateral. */
  contenedor: React.RefObject<HTMLElement | null>;
}) {
  const movil = useIsMobile();
  const reducido = useReducedMotion();
  const { ancho, fijar } = useAnchoFlotante();
  const lista = p.abiertos.map((a) => ({ a, def: panelPorId(a.id) })).filter((x): x is { a: PanelAbierto; def: DefPanel } => !!x.def && puedeVer(rol, x.def.id));
  const activo = lista.find((x) => x.a.id === p.activo) ?? lista[lista.length - 1];
  const tamano: Tamano = activo ? (p.tamanos[activo.def.id] ?? activo.def.tamano ?? 'lateral') : 'lateral';
  const modo = !activo ? null : p.oculto ? 'oculto' : movil ? 'movil' : tamano;

  // Foco a la pestaña activa cuando se abre un panel desde un botón, la paleta o una tarjeta.
  useEffect(() => {
    if (!p.pedidoFoco || !p.activo) return;
    const t = setTimeout(() => document.getElementById(`pestana-${p.activo}`)?.focus(), 60);
    return () => clearTimeout(t);
  }, [p.pedidoFoco]); // eslint-disable-line react-hooks/exhaustive-deps

  // Esc con el foco en el mapa o en ningún lado cierra el panel lateral activo.
  useEffect(() => {
    if (modo !== 'lateral' || !activo) return;
    const f = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const el = document.activeElement;
      if (el === document.body || el?.closest('.maplibregl-map')) { e.preventDefault(); p.cerrar(activo.a.id); }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [modo, activo, p]);

  const alternarTamano = activo && !movil ? () => {
    p.setTamanos((t) => ({ ...t, [activo.def.id]: tamano === 'amplio' ? 'lateral' : 'amplio' }));
    setTimeout(() => document.getElementById(`pestana-${activo.a.id}`)?.focus(), 80);
  } : undefined;

  const cabecera = activo && (
    <Cabecera lista={lista} activo={activo.a.id} p={p} tamano={tamano} alternarTamano={alternarTamano} />
  );
  const cuerpo = activo && (
    <div className="relative min-h-0 flex-1 @container">
      {lista.map(({ a, def }) => {
        const C = def.componente;
        const sel = a.id === activo.a.id;
        return (
          <div key={a.id} id={`panel-${a.id}`} role="tabpanel" aria-labelledby={`pestana-${a.id}`} hidden={!sel}
            className={cn('absolute inset-0', sel && 'animate-in fade-in-0 duration-200')}>
            <C {...base} params={a.params} />
          </div>
        );
      })}
    </div>
  );
  const escape = (e: { preventDefault: () => void }) => { e.preventDefault(); if (activo) p.cerrar(activo.a.id); };

  if (modo === 'oculto') {
    const Icono = activo!.def.icono;
    return (
      <Button variant="secondary" onClick={p.mostrar} aria-label={`Mostrar las vistas abiertas (${lista.length})`}
        className="absolute bottom-3 left-1/2 z-30 h-10 -translate-x-1/2 gap-2 rounded-full border bg-background/95 px-4 shadow-lg animate-in fade-in-0 slide-in-from-bottom-2 md:right-3 md:left-auto md:translate-x-0">
        <Icono aria-hidden /> Vistas abiertas <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{lista.length}</span>
      </Button>
    );
  }

  if (modo === 'movil') {
    return (
      // Deslizar hacia abajo o tocar fuera minimiza; Esc o la X cierran el panel activo.
      <Sheet open onOpenChange={(o) => { if (!o) p.ocultar(); }}>
        <SheetContent side="bottom" showCloseButton={false} data-paneles onEscapeKeyDown={escape} onCloseAutoFocus={(e) => e.preventDefault()}
          className="gap-0 overflow-hidden rounded-t-2xl p-0 data-[side=bottom]:h-[92dvh]">
          <SheetTitle className="sr-only">Paneles</SheetTitle>
          <SheetDescription className="sr-only">Vistas abiertas desde el Asistente</SheetDescription>
          <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/30" aria-hidden />
          {cabecera}
          {cuerpo}
        </SheetContent>
      </Sheet>
    );
  }

  if (modo === 'amplio') {
    return (
      <DialogPrimitive.Root open onOpenChange={(o) => { if (!o && activo) p.cerrar(activo.a.id); }}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/15 supports-backdrop-filter:backdrop-blur-[2px] data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
          <DialogPrimitive.Content data-paneles onEscapeKeyDown={escape} onCloseAutoFocus={(e) => e.preventDefault()} onOpenAutoFocus={(e) => { e.preventDefault(); document.getElementById(`pestana-${activo!.a.id}`)?.focus(); }}
            className="fixed inset-3 z-50 flex flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-[0.98] data-closed:animate-out data-closed:fade-out-0 lg:inset-5">
            <DialogPrimitive.Title className="sr-only">{tituloDe(activo!.def, activo!.a.params)}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">Vista abierta desde el Asistente. Esc la cierra.</DialogPrimitive.Description>
            {cabecera}
            {cuerpo}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    );
  }

  return (
    <AnimatePresence>
      {modo === 'lateral' && (
        <motion.section key="paneles" data-paneles aria-label="Paneles abiertos"
          initial={reducido ? { opacity: 0 } : { opacity: 0, x: 32, scale: 0.985 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={reducido ? { opacity: 0 } : { opacity: 0, x: 32, scale: 0.985 }}
          transition={reducido ? { duration: 0.12 } : { type: 'spring', stiffness: 420, damping: 36 }}
          onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented && activo) { e.preventDefault(); p.cerrar(activo.a.id); } }}
          style={{ width: ancho, '--ancho-panel-flotante': `${ancho}px` } as CSSProperties}
          className="absolute top-3 right-3 bottom-3 z-30 flex max-w-[calc(100%-1.5rem)] origin-right flex-col overflow-hidden rounded-xl border bg-background/[.97] shadow-xl supports-backdrop-filter:backdrop-blur-md">
          <Asa ancho={ancho} fijar={fijar} contenedor={contenedor} />
          {cabecera}
          {cuerpo}
        </motion.section>
      )}
    </AnimatePresence>
  );
}

function Cabecera({ lista, activo, p, tamano, alternarTamano }: {
  lista: { a: PanelAbierto; def: DefPanel }[]; activo: string; p: EstadoPaneles; tamano: Tamano; alternarTamano?: () => void;
}) {
  const pestanas = useRef<HTMLDivElement>(null);
  // Flechas, Inicio y Fin recorren las pestañas (patrón ARIA de pestañas con activación automática).
  const teclas = (e: KE<HTMLButtonElement>) => {
    const i = lista.findIndex((x) => x.a.id === activo);
    const j = e.key === 'ArrowRight' ? (i + 1) % lista.length : e.key === 'ArrowLeft' ? (i - 1 + lista.length) % lista.length : e.key === 'Home' ? 0 : e.key === 'End' ? lista.length - 1 : -1;
    if (j < 0) { if (e.key === 'Delete') { e.preventDefault(); p.cerrar(activo); } return; }
    e.preventDefault();
    p.setActivo(lista[j].a.id);
    requestAnimationFrame(() => document.getElementById(`pestana-${lista[j].a.id}`)?.focus());
  };
  return (
    <div className="flex shrink-0 items-center gap-1 border-b px-1.5 py-1.5">
      <div ref={pestanas} role="tablist" aria-label="Paneles abiertos" className="scroll-fino flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        {lista.map(({ a, def }) => {
          const sel = a.id === activo;
          const titulo = tituloDe(def, a.params);
          return (
            <div key={a.id} className={cn('flex shrink-0 items-center rounded-lg transition-colors', sel ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground')}>
              <button id={`pestana-${a.id}`} role="tab" type="button" aria-selected={sel} aria-controls={`panel-${a.id}`} tabIndex={sel ? 0 : -1}
                onClick={() => p.setActivo(a.id)} onKeyDown={teclas}
                className="flex h-9 items-center gap-1.5 rounded-lg pr-1 pl-2.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:h-8">
                <def.icono className="size-4 shrink-0" aria-hidden /> <span className="max-w-44 truncate">{titulo}</span>
              </button>
              <button type="button" onClick={() => p.cerrar(a.id)} aria-label={`Cerrar ${titulo}`} title={`Cerrar ${titulo}`}
                className="mr-0.5 flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
      {alternarTamano && (
        <Button variant="ghost" size="icon-sm" onClick={alternarTamano} aria-label={tamano === 'amplio' ? 'Reducir a panel lateral' : 'Ampliar el panel'} title={tamano === 'amplio' ? 'Reducir' : 'Ampliar'}>
          {tamano === 'amplio' ? <Minimize2 /> : <Maximize2 />}
        </Button>
      )}
      {lista.length > 1 && (
        <Button variant="ghost" size="icon-sm" onClick={p.cerrarTodos} aria-label="Cerrar todos los paneles" title="Cerrar todos">
          <PanelRightClose />
        </Button>
      )}
    </div>
  );
}

/** Borde izquierdo arrastrable (y con teclado) para el ancho del panel lateral. Doble clic lo restablece. */
function Asa({ ancho, fijar, contenedor }: { ancho: number; fijar: (v: number) => void; contenedor: React.RefObject<HTMLElement | null> }) {
  const inicio = useRef<{ x: number; ancho: number } | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const maximo = () => Math.max(ANCHO_MIN, (contenedor.current?.clientWidth ?? 1200) - 140);
  const limitar = (v: number) => Math.round(Math.min(maximo(), Math.max(ANCHO_MIN, v)));
  return (
    <div role="separator" aria-orientation="vertical" aria-label="Ancho del panel" tabIndex={0}
      aria-valuemin={ANCHO_MIN} aria-valuemax={maximo()} aria-valuenow={ancho}
      onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); inicio.current = { x: e.clientX, ancho }; setArrastrando(true); }}
      onPointerMove={(e) => { if (inicio.current) fijar(limitar(inicio.current.ancho + inicio.current.x - e.clientX)); }}
      onPointerUp={() => { inicio.current = null; setArrastrando(false); }}
      onPointerCancel={() => { inicio.current = null; setArrastrando(false); }}
      onDoubleClick={() => fijar(ANCHO_POR_DEFECTO)}
      onKeyDown={(e) => {
        const paso = e.shiftKey ? 80 : 24;
        const v = e.key === 'ArrowLeft' ? ancho + paso : e.key === 'ArrowRight' ? ancho - paso : e.key === 'Home' ? ANCHO_MIN : e.key === 'End' ? maximo() : e.key === 'Enter' ? ANCHO_POR_DEFECTO : null;
        if (v != null) { e.preventDefault(); fijar(limitar(v)); }
      }}
      className="group absolute inset-y-0 left-0 z-10 w-2.5 cursor-col-resize touch-none outline-none">
      <span className={cn('absolute inset-y-3 left-0.5 w-1 rounded-full transition-colors group-hover:bg-ring/50 group-focus-visible:bg-ring', arrastrando && 'bg-ring')} />
    </div>
  );
}
