// Paneles sobre el mapa del Asistente. Tres presentaciones:
//  · lateral (escritorio): tarjeta flotante a la derecha del mapa, redimensionable; no es modal (el mapa y el chat
//    siguen usables). Esc cierra el panel activo; el foco vuelve a quien lo abrió.
//  · amplio (escritorio): ventana grande y modal para las vistas que traen su propio mapa; foco atrapado.
//  · celular: sheet inferior a pantalla completa, modal.
// Varios paneles abiertos se muestran como pestañas: se reordenan arrastrándolas (o con Ctrl+Mayús+flechas), cada panel
// recuerda su ancho y uno puede ir al lado del activo (arrastrando su pestaña a la izquierda o con «Ver al lado»).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent as KE } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { ArrowLeftRight, Columns2, Maximize2, Minimize2, PanelRightClose, X } from 'lucide-react';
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
  // Panel que se ve al lado del activo (dos columnas en escritorio). Sigue en la lista de abiertos.
  const [lado, setLado] = useState<string | null>(null);
  const retorno = useRef<HTMLElement | null>(null);

  const abrir = useCallback((id: string, params: ParamsPanel = {}, { enfocar = true }: { enfocar?: boolean } = {}) => {
    if (!panelPorId(id) || panelPorId(id)?.accion) return;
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
      setLado((x) => (x === id ? null : x));
      setActivo((a) => {
        if (a !== id) return a;
        const sig = (resto[i] ?? resto[i - 1])?.id ?? null;
        // Si el siguiente es el que estaba al lado, pasa a ser el activo y se deshace la división.
        setLado((x) => (x === sig ? null : x));
        return sig;
      });
      // Quedan otros: el foco pasa a la pestaña activa. Era el último: vuelve a quien lo abrió (o al campo del chat).
      if (!resto.length) devolverFoco(); else if (document.activeElement?.closest('[data-paneles]') || document.activeElement === document.body) setPedidoFoco((n) => n + 1);
      return resto;
    });
  }, []);

  const cerrarTodos = useCallback(() => { setAbiertos([]); setActivo(null); setLado(null); setOculto(false); devolverFoco(); }, []);
  /** Mueve la pestaña `id` a la posición `destino` (índice en la lista de abiertos). */
  const mover = useCallback((id: string, destino: number) => {
    setAbiertos((l) => {
      const i = l.findIndex((x) => x.id === id);
      if (i < 0) return l;
      const resto = l.filter((x) => x.id !== id);
      const j = Math.max(0, Math.min(resto.length, destino > i ? destino - 1 : destino));
      return [...resto.slice(0, j), l[i], ...resto.slice(j)];
    });
  }, []);
  /** Muestra `id` al lado del panel activo (null deshace la división). */
  const alLado = useCallback((id: string | null) => {
    setLado(id);
    if (id) setActivo((a) => (a === id ? null : a));
  }, []);
  const ocultar = useCallback(() => { setOculto(true); devolverFoco(); }, []);
  const mostrar = useCallback(() => { setOculto(false); setPedidoFoco((n) => n + 1); }, []);
  /** Al cambiar de conversación: abre los paneles que tenía, sin mover el foco. */
  const restaurar = useCallback((l: PanelAbierto[]) => {
    const validos = l.filter((x) => panelPorId(x.id) && !panelPorId(x.id)?.accion);
    // Activa el último panel lateral: al volver a una conversación no salta una ventana modal.
    const lateral = [...validos].reverse().find((x) => (panelPorId(x.id)?.tamano ?? 'lateral') === 'lateral');
    setAbiertos(validos); setActivo((lateral ?? validos[validos.length - 1])?.id ?? null); setTamanos({}); setLado(null);
    // En el celular (sheet a pantalla completa) o si solo hay vistas amplias, quedan minimizados: no salta un modal.
    setOculto(validos.length > 0 && (window.innerWidth < 768 || !lateral));
  }, []);

  // Elegir como activo el panel que estaba al lado los intercambia.
  const activar = useCallback((id: string) => {
    setActivo((a) => { setLado((x) => (x === id ? a : x)); return id; });
  }, []);

  return { abiertos, activo, setActivo: activar, abrir, cerrar, cerrarTodos, restaurar, tamanos, setTamanos, pedidoFoco, oculto, ocultar, mostrar, lado, alLado, mover };
}
export type EstadoPaneles = ReturnType<typeof usePanelesAbiertos>;

// Ancho de cada panel lateral (lo recuerda por panel). Lo comparten el panel y el mapa, que deja libre ese espacio al encuadrar.
const leer = (k: string) => { try { const v = Number(localStorage.getItem(k)); return v >= ANCHO_MIN ? v : null; } catch { return null; } };
const anchoGeneral = leer(LLAVE_ANCHO) ?? ANCHO_POR_DEFECTO;
let anchos: Record<string, number> = {};
const oyentesAncho = new Set<() => void>();
const anchoDe = (id: string | null | undefined) => (id ? (anchos[id] ??= leer(`${LLAVE_ANCHO}:${id}`) ?? anchoGeneral) : anchoGeneral);
function useAnchos() {
  useSyncExternalStore((cb) => { oyentesAncho.add(cb); return () => { oyentesAncho.delete(cb); }; }, () => anchos);
  const fijar = useCallback((id: string, v: number) => {
    anchos = { ...anchos, [id]: v }; oyentesAncho.forEach((o) => o());
    try { localStorage.setItem(`${LLAVE_ANCHO}:${id}`, String(Math.round(v))); localStorage.setItem(LLAVE_ANCHO, String(Math.round(v))); } catch { /* sin almacenamiento */ }
  }, []);
  return { anchoDe, fijar };
}
const SEPARACION = 12;
// Ancho que ocupan de verdad los paneles laterales (una o dos columnas), para que el mapa encuadre en el resto.
let anchoOcupado = 0;
const fijarOcupado = (v: number) => { if (v !== anchoOcupado) { anchoOcupado = v; oyentesAncho.forEach((o) => o()); } };
/** Ancho mínimo de cada columna cuando hay dos paneles lado a lado. */
const MIN_DIVIDIDO = 300;

const tituloDe = (def: DefPanel, params: ParamsPanel) => (typeof params.zona === 'string' ? `${def.titulo} · ${params.zona}` : def.titulo);

/** Ancho que tapa el panel lateral sobre el mapa (para que los encuadres lo dejen libre). */
export function useRellenoPaneles(p: EstadoPaneles, rol: Rol) {
  const movil = useIsMobile();
  const ocupado = useSyncExternalStore((cb) => { oyentesAncho.add(cb); return () => { oyentesAncho.delete(cb); }; }, () => anchoOcupado);
  const activo = p.activo ? panelPorId(p.activo) : undefined;
  const tamano = activo ? (p.tamanos[activo.id] ?? activo.tamano ?? 'lateral') : null;
  if (movil || p.oculto || !activo || !puedeVer(rol, activo.id) || tamano !== 'lateral') return 0;
  return ocupado;
}

export function PanelesFlotantes({ p, rol, base, contenedor }: {
  p: EstadoPaneles; rol: Rol;
  base: Omit<PropsPanel, 'params'>;
  /** Elemento del mapa: limita el ancho del panel lateral. */
  contenedor: React.RefObject<HTMLElement | null>;
}) {
  const movil = useIsMobile();
  const reducido = useReducedMotion();
  const { anchoDe, fijar } = useAnchos();
  const lista = p.abiertos.map((a) => ({ a, def: panelPorId(a.id) })).filter((x): x is { a: PanelAbierto; def: DefPanel } => !!x.def && puedeVer(rol, x.def.id));
  const ladoX = lista.find((x) => x.a.id === p.lado && x.a.id !== p.activo);
  const activo = lista.find((x) => x.a.id === p.activo) ?? [...lista].reverse().find((x) => x !== ladoX);
  const [arrastrada, setArrastrada] = useState<string | null>(null);
  // Ancho del mapa (donde flotan los paneles): decide si caben dos columnas.
  const [anchoMapa, setAnchoMapa] = useState(1200);
  useEffect(() => {
    const el = contenedor.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAnchoMapa(el.clientWidth));
    ro.observe(el); setAnchoMapa(el.clientWidth);
    return () => ro.disconnect();
  }, [contenedor, lista.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const disponible = Math.max(ANCHO_MIN, anchoMapa - SEPARACION * 2);
  const cabenDos = disponible >= MIN_DIVIDIDO * 2 + SEPARACION;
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
    <Cabecera lista={modo === 'lateral' && ladoX ? lista.filter((x) => x !== ladoX) : lista} todos={lista} activo={activo.a.id} p={p} tamano={tamano} alternarTamano={alternarTamano}
      arrastrada={arrastrada} setArrastrada={setArrastrada} dividir={modo === 'lateral' && !ladoX && lista.length > 1 && cabenDos ? () => p.alLado(lista.filter((x) => x !== activo)[lista.length - 2]?.a.id ?? null) : undefined} />
  );
  const cuerpo = activo && (
    <div className="relative min-h-0 flex-1 @container">
      {lista.map(({ a, def }) => {
        if (modo === 'lateral' && a.id === ladoX?.a.id) return null;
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

  // Con dos columnas, cada una se ajusta al espacio del mapa (mínimo MIN_DIVIDIDO); el ancho guardado no se pierde.
  const conLado = !!ladoX && cabenDos;
  const maximoTotal = () => (conLado ? disponible : Math.max(ANCHO_MIN, anchoMapa - 140));
  const ancho = conLado ? Math.max(MIN_DIVIDIDO, Math.min(anchoDe(activo?.a.id), disponible - MIN_DIVIDIDO - SEPARACION)) : Math.min(anchoDe(activo?.a.id), Math.max(ANCHO_MIN, anchoMapa - SEPARACION * 2));
  const anchoLado = Math.max(MIN_DIVIDIDO, Math.min(anchoDe(ladoX?.a.id), disponible - ancho - SEPARACION));
  useEffect(() => { fijarOcupado(modo === 'lateral' ? ancho + SEPARACION + (conLado ? anchoLado + SEPARACION : 0) : 0); });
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

  const soltarAlLado = (e: React.DragEvent) => {
    const id = e.dataTransfer.getData('text/x-panel');
    if (id && id !== activo?.a.id) { e.preventDefault(); p.alLado(id); }
    setArrastrada(null);
  };
  return (
    <AnimatePresence>
      {/* Zona para soltar una pestaña y verla al lado del panel activo. */}
      {modo === 'lateral' && arrastrada && arrastrada !== activo?.a.id && arrastrada !== ladoX?.a.id && (
        cabenDos ? (
          <div key="soltar" onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }} onDrop={soltarAlLado}
            style={{ right: Math.min(ancho, disponible - MIN_DIVIDIDO - SEPARACION) + SEPARACION * 2, width: MIN_DIVIDIDO }}
            className="absolute top-3 bottom-3 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-acento/70 bg-acento/10 p-3 text-center text-sm font-medium text-foreground backdrop-blur-sm">
            <span className="flex items-center gap-2 rounded-full bg-background/90 px-3 py-1.5 shadow-sm"><Columns2 className="size-4 shrink-0" aria-hidden /> Soltar aquí para verla al lado</span>
          </div>
        ) : (
          <div key="sin-espacio" className="pointer-events-none absolute top-3 left-3 z-30 max-w-64 rounded-xl border bg-background/95 p-3 text-xs text-muted-foreground shadow-lg">
            Para ver dos paneles lado a lado, el mapa necesita al menos {MIN_DIVIDIDO * 2 + SEPARACION * 3} px: angoste el chat o cierre la barra lateral.
          </div>
        )
      )}
      {modo === 'lateral' && ladoX && conLado && (
        <motion.section key={`lado-${ladoX.a.id}`} data-paneles aria-label={`Al lado: ${tituloDe(ladoX.def, ladoX.a.params)}`}
          initial={reducido ? { opacity: 0 } : { opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={reducido ? { opacity: 0 } : { opacity: 0, x: 24 }}
          transition={reducido ? { duration: 0.12 } : { type: 'spring', stiffness: 420, damping: 36 }}
          onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); p.alLado(null); } }}
          style={{ width: anchoLado, right: ancho + SEPARACION * 2 } as CSSProperties}
          className="absolute top-3 bottom-3 z-30 flex flex-col overflow-hidden rounded-xl border bg-background/[.97] shadow-xl supports-backdrop-filter:backdrop-blur-md">
          <Asa ancho={anchoLado} fijar={(v) => fijar(ladoX.a.id, v)} minimo={MIN_DIVIDIDO} maximo={() => Math.max(MIN_DIVIDIDO, disponible - ancho - SEPARACION)} etiqueta="Ancho del panel de al lado" />
          <div className="flex shrink-0 items-center gap-1 border-b px-1.5 py-1.5">
            <div draggable onDragStart={(e) => { e.dataTransfer.setData('text/x-panel', ladoX.a.id); e.dataTransfer.effectAllowed = 'move'; setArrastrada(ladoX.a.id); }} onDragEnd={() => setArrastrada(null)}
              className="flex min-w-0 flex-1 cursor-grab items-center gap-1.5 px-2.5 text-sm font-medium active:cursor-grabbing">
              <ladoX.def.icono className="size-4 shrink-0" aria-hidden /> <span className="truncate">{tituloDe(ladoX.def, ladoX.a.params)}</span>
            </div>
            <Button variant="ghost" size="icon-sm" onClick={() => p.setActivo(ladoX.a.id)} aria-label="Intercambiar con el panel principal" title="Intercambiar"><ArrowLeftRight /></Button>
            <Button variant="ghost" size="icon-sm" onClick={() => p.alLado(null)} aria-label={`Quitar «${tituloDe(ladoX.def, ladoX.a.params)}» de al lado (sigue abierto como pestaña)`} title="Quitar de al lado"><X /></Button>
          </div>
          <div className="relative min-h-0 flex-1 @container">
            <div className="absolute inset-0 animate-in fade-in-0 duration-200"><ladoX.def.componente {...base} params={ladoX.a.params} /></div>
          </div>
        </motion.section>
      )}
      {modo === 'lateral' && (
        <motion.section key="paneles" data-paneles aria-label="Paneles abiertos"
          initial={reducido ? { opacity: 0 } : { opacity: 0, x: 32, scale: 0.985 }}
          animate={{ opacity: 1, x: 0, scale: 1 }}
          exit={reducido ? { opacity: 0 } : { opacity: 0, x: 32, scale: 0.985 }}
          transition={reducido ? { duration: 0.12 } : { type: 'spring', stiffness: 420, damping: 36 }}
          onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented && activo) { e.preventDefault(); p.cerrar(activo.a.id); } }}
          style={{ width: ancho, '--ancho-panel-flotante': `${ancho}px` } as CSSProperties}
          className="absolute top-3 right-3 bottom-3 z-30 flex max-w-[calc(100%-1.5rem)] origin-right flex-col overflow-hidden rounded-xl border bg-background/[.97] shadow-xl supports-backdrop-filter:backdrop-blur-md">
          <Asa ancho={ancho} fijar={(v) => fijar(activo!.a.id, v)} minimo={conLado ? MIN_DIVIDIDO : ANCHO_MIN} maximo={() => (conLado ? Math.max(MIN_DIVIDIDO, disponible - MIN_DIVIDIDO - SEPARACION) : maximoTotal())} etiqueta="Ancho del panel" />
          {cabecera}
          {cuerpo}
        </motion.section>
      )}
    </AnimatePresence>
  );
}

function Cabecera({ lista, todos, activo, p, tamano, alternarTamano, arrastrada, setArrastrada, dividir }: {
  lista: { a: PanelAbierto; def: DefPanel }[]; todos: { a: PanelAbierto; def: DefPanel }[]; activo: string; p: EstadoPaneles; tamano: Tamano; alternarTamano?: () => void;
  arrastrada: string | null; setArrastrada: (id: string | null) => void; dividir?: () => void;
}) {
  const pestanas = useRef<HTMLDivElement>(null);
  const [destino, setDestino] = useState<{ id: string; antes: boolean } | null>(null);
  const indice = (id: string) => todos.findIndex((x) => x.a.id === id);
  // Flechas, Inicio y Fin recorren las pestañas (patrón ARIA de pestañas con activación automática).
  // Ctrl+Mayús+flecha mueve la pestaña activa.
  const teclas = (e: KE<HTMLButtonElement>) => {
    const i = lista.findIndex((x) => x.a.id === activo);
    if (e.ctrlKey && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const vecino = lista[e.key === 'ArrowLeft' ? i - 1 : i + 1];
      if (vecino) p.mover(activo, indice(vecino.a.id) + (e.key === 'ArrowRight' ? 1 : 0));
      requestAnimationFrame(() => document.getElementById(`pestana-${activo}`)?.focus());
      return;
    }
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
            <div key={a.id} draggable
              onDragStart={(e) => { e.dataTransfer.setData('text/x-panel', a.id); e.dataTransfer.effectAllowed = 'move'; setArrastrada(a.id); }}
              onDragEnd={() => { setArrastrada(null); setDestino(null); }}
              onDragOver={(e) => {
                if (!arrastrada || arrastrada === a.id) return;
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                setDestino({ id: a.id, antes: e.clientX < r.left + r.width / 2 });
              }}
              onDragLeave={() => setDestino((d) => (d?.id === a.id ? null : d))}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('text/x-panel');
                e.preventDefault();
                if (id && id !== a.id) {
                  if (id === p.lado) p.alLado(null);
                  p.mover(id, indice(a.id) + (destino?.id === a.id && !destino.antes ? 1 : 0));
                }
                setDestino(null); setArrastrada(null);
              }}
              title="Arrastre para reordenar, o a la izquierda para verla al lado"
              className={cn('relative flex shrink-0 cursor-grab items-center rounded-lg transition-colors active:cursor-grabbing', sel ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                arrastrada === a.id && 'opacity-50')}>
              {destino?.id === a.id && <span aria-hidden className={cn('absolute inset-y-1 w-0.5 rounded-full bg-acento', destino.antes ? '-left-0.5' : '-right-0.5')} />}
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
      {dividir && (
        <Button variant="ghost" size="icon-sm" onClick={dividir} aria-label="Ver otra pestaña al lado" title="Ver al lado (o arrastre una pestaña a la izquierda)">
          <Columns2 />
        </Button>
      )}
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
function Asa({ ancho, fijar, maximo, etiqueta, minimo = ANCHO_MIN }: { ancho: number; fijar: (v: number) => void; maximo: () => number; etiqueta: string; minimo?: number }) {
  const inicio = useRef<{ x: number; ancho: number } | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const limitar = (v: number) => Math.round(Math.min(maximo(), Math.max(minimo, v)));
  return (
    <div role="separator" aria-orientation="vertical" aria-label={etiqueta} tabIndex={0}
      aria-valuemin={minimo} aria-valuemax={maximo()} aria-valuenow={ancho}
      onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); inicio.current = { x: e.clientX, ancho }; setArrastrando(true); }}
      onPointerMove={(e) => { if (inicio.current) fijar(limitar(inicio.current.ancho + inicio.current.x - e.clientX)); }}
      onPointerUp={() => { inicio.current = null; setArrastrando(false); }}
      onPointerCancel={() => { inicio.current = null; setArrastrando(false); }}
      onDoubleClick={() => fijar(ANCHO_POR_DEFECTO)}
      onKeyDown={(e) => {
        const paso = e.shiftKey ? 80 : 24;
        const v = e.key === 'ArrowLeft' ? ancho + paso : e.key === 'ArrowRight' ? ancho - paso : e.key === 'Home' ? minimo : e.key === 'End' ? maximo() : e.key === 'Enter' ? ANCHO_POR_DEFECTO : null;
        if (v != null) { e.preventDefault(); fijar(limitar(v)); }
      }}
      className="group absolute inset-y-0 left-0 z-10 w-2.5 cursor-col-resize touch-none outline-none">
      <span className={cn('absolute inset-y-3 left-0.5 w-1 rounded-full transition-colors group-hover:bg-ring/50 group-focus-visible:bg-ring', arrastrando && 'bg-ring')} />
    </div>
  );
}
