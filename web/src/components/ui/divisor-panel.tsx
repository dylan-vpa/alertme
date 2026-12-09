import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';

/**
 * Ancho del panel izquierdo (chat o lista) junto al mapa, ajustable arrastrando el borde.
 * Es una columna de un grid, no un panel con scroll propio: así el lienzo sigue teniendo un solo scroll
 * pegado al borde derecho de la pantalla. Se recuerda por vista en localStorage; doble clic lo restablece.
 */
export function useAnchoPanel(clave: string, { min = 320, max = 760, mapaMin = 360 } = {}) {
  const llave = `tp:ancho-panel:${clave}`;
  const [ancho, setAncho] = useState<number | null>(() => {
    try { const v = Number(localStorage.getItem(llave)); return v >= min ? v : null; } catch { return null; }
  });
  const contenedor = useRef<HTMLDivElement>(null);

  // `piso`: si el panel arrancó por debajo del mínimo (pantallas angostas), no salta de golpe al mínimo.
  const limitar = useCallback((v: number, total = contenedor.current?.getBoundingClientRect().width ?? Infinity, piso = min) => {
    // En pantallas angostas el mapa conserva al menos el 40 % del ancho, aunque el panel quede bajo su mínimo.
    const tope = Math.min(max, total - Math.min(mapaMin, total * 0.4));
    return Math.round(Math.max(Math.min(min, piso, tope), Math.min(v, tope)));
  }, [min, max, mapaMin]);

  const fijar = useCallback((v: number | null) => {
    setAncho(v);
    try { if (v == null) localStorage.removeItem(llave); else localStorage.setItem(llave, String(v)); } catch { /* almacenamiento no disponible */ }
  }, [llave]);

  // Si la ventana se achica, el panel no puede dejar el mapa por debajo de su mínimo.
  useEffect(() => {
    if (ancho == null) return;
    const alCambiar = () => setAncho((a) => (a == null ? a : limitar(a)));
    window.addEventListener('resize', alCambiar);
    return () => window.removeEventListener('resize', alCambiar);
  }, [ancho, limitar]);

  /** Clase y estilo del grid: con ancho guardado reemplaza las columnas por defecto desde md. */
  const columnas = ancho == null ? null : 'md:[grid-template-columns:var(--ancho-panel)_minmax(0,1fr)]';
  const estilo = (ancho == null ? {} : { '--ancho-panel': `${ancho}px` }) as CSSProperties;

  return { ancho, columnas, estilo, contenedor, fijar, limitar, min, max };
}

type Ancho = ReturnType<typeof useAnchoPanel>;

/** Borde arrastrable. Va dentro de la celda del mapa (posicionada), pegado a su lado izquierdo. */
export function DivisorPanel({ panel, etiqueta = 'Ancho del panel', className }: { panel: Ancho; etiqueta?: string; className?: string }) {
  const [arrastrando, setArrastrando] = useState(false);
  const inicio = useRef<{ x: number; ancho: number; total: number } | null>(null);
  const totalDe = (el: HTMLElement) => el.parentElement?.parentElement?.getBoundingClientRect().width ?? Infinity;

  // Ancho actual del panel = distancia entre el borde izquierdo del grid y la celda del mapa (padre del divisor).
  const anchoActual = (el: HTMLElement) => {
    const celda = el.parentElement?.getBoundingClientRect();
    const grid = el.parentElement?.parentElement?.getBoundingClientRect();
    return celda && grid ? celda.left - grid.left : panel.min;
  };

  const alBajar = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    inicio.current = { x: e.clientX, ancho: panel.ancho ?? anchoActual(e.currentTarget), total: totalDe(e.currentTarget) };
    setArrastrando(true);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
  };
  const alMover = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!inicio.current) return;
    panel.fijar(panel.limitar(inicio.current.ancho + e.clientX - inicio.current.x, inicio.current.total, inicio.current.ancho));
  };
  const alSoltar = () => {
    inicio.current = null;
    setArrastrando(false);
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
  };
  const alTecla = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const paso = e.shiftKey ? 64 : 16;
    const actual = panel.ancho ?? anchoActual(e.currentTarget);
    const total = totalDe(e.currentTarget);
    if (e.key === 'ArrowLeft') { e.preventDefault(); panel.fijar(panel.limitar(actual - paso, total, actual)); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); panel.fijar(panel.limitar(actual + paso, total, actual)); }
    else if (e.key === 'Home') { e.preventDefault(); panel.fijar(panel.limitar(panel.min, total)); }
    else if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); panel.fijar(null); }
  };

  return (
    <div
      role="separator" aria-orientation="vertical" aria-label={`${etiqueta}. Arrastre o use las flechas; doble clic o Enter lo restablece.`}
      aria-valuemin={panel.min} aria-valuemax={panel.max} aria-valuenow={panel.ancho ?? undefined}
      tabIndex={0} title="Arrastre para cambiar el ancho · doble clic para restablecer"
      onPointerDown={alBajar} onPointerMove={alMover} onPointerUp={alSoltar} onPointerCancel={alSoltar}
      onDoubleClick={() => panel.fijar(null)} onKeyDown={alTecla}
      className={cn('group/divisor absolute inset-y-0 -left-1 z-30 hidden w-3 cursor-col-resize touch-none outline-none md:block', className)}
    >
      <span className={cn('absolute inset-y-3 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-transparent transition-colors',
        'group-hover/divisor:bg-black/15 group-focus-visible/divisor:bg-primary', arrastrando && 'bg-primary!')} />
    </div>
  );
}
