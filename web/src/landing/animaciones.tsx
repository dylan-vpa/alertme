import { useEffect, useRef } from 'react';
import { motion, type MotionValue } from 'motion/react';
import { useQuieto } from './accesibilidad';
import { cn } from '@/lib/utils';

// Lenguaje de movimiento propio de AlertMe, ligado a la lluvia: gotas que caen, lluvia que se intensifica
// y un pluviómetro que se llena. Todo respeta prefers-reduced-motion (MotionConfig reducedMotion="user" y
// useReducedMotion) y solo anima mientras está en pantalla.

/** Título cuyas palabras caen como gotas y se asientan (una vez, al entrar en vista). */
export function TituloGota({ texto, className, alCargar }: { texto: string; className?: string; alCargar?: boolean }) {
  const palabras = texto.split(' ');
  const quieto = useQuieto();
  if (quieto) return <span className={cn('block', className)}>{texto}</span>;
  const inicio = alCargar ? { animate: 'dentro' } : { whileInView: 'dentro', viewport: { once: true, margin: '-40px' } };
  return (
    <motion.span className={cn('block', className)} initial="fuera" {...inicio} transition={{ staggerChildren: 0.045, delayChildren: alCargar ? 0.1 : 0 }}>
      <span className="sr-only">{texto}</span>
      <span aria-hidden>
        {palabras.map((w, i) => (
          <motion.span key={i} className="inline-block will-change-transform"
            variants={{ fuera: { y: '-0.55em', opacity: 0, filter: 'blur(6px)' }, dentro: { y: 0, opacity: 1, filter: 'blur(0px)' } }}
            transition={{ type: 'spring', stiffness: 380, damping: 26, mass: 0.7 }}>
            {w}{i < palabras.length - 1 ? ' ' : ''}
          </motion.span>
        ))}
      </span>
    </motion.span>
  );
}

interface Gota { x: number; y: number; v: number; l: number; a: number }

/**
 * Lluvia en canvas: trazos inclinados y livianos. `intensidad` (0–1, número o MotionValue) decide cuántas
 * gotas caen y qué tan rápido. Decorativa (aria-hidden); con movimiento reducido no se dibuja.
 */
export function Lluvia({ intensidad = 0.4, color = '255 255 255', className }: { intensidad?: number | MotionValue<number>; color?: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const quieto = useQuieto();
  useEffect(() => {
    const cv = ref.current;
    if (!cv || quieto) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const MAX = 220;
    const gotas: Gota[] = [];
    let w = 0, h = 0, raf = 0, visible = false, ultimo = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const medir = () => {
      const r = cv.getBoundingClientRect();
      w = r.width; h = r.height;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const nueva = (arriba: boolean): Gota => ({ x: Math.random() * (w + 120) - 60, y: arriba ? -Math.random() * h * 0.3 : Math.random() * h, v: 0.6 + Math.random() * 0.5, l: 8 + Math.random() * 14, a: 0.12 + Math.random() * 0.28 });
    const valor = () => (typeof intensidad === 'number' ? intensidad : intensidad.get());
    const cuadro = (t: number) => {
      raf = 0;
      if (!visible) return;
      const dt = Math.min(48, ultimo ? t - ultimo : 16) / 16;
      ultimo = t;
      const k = Math.max(0, Math.min(1, valor()));
      const objetivo = Math.round(12 + k * (MAX - 12));
      while (gotas.length < objetivo) gotas.push(nueva(gotas.length > 20));
      if (gotas.length > objetivo) gotas.length = objetivo;
      ctx.clearRect(0, 0, w, h);
      ctx.lineCap = 'round';
      ctx.lineWidth = 1.1;
      const vel = 7 + k * 11, viento = 1.2 + k * 2.4;
      // Tres trazos por cuadro (uno por nivel de opacidad) en vez de uno por gota.
      const capas = [new Path2D(), new Path2D(), new Path2D()];
      for (const g of gotas) {
        g.y += g.v * vel * dt; g.x -= g.v * viento * dt * 0.35;
        if (g.y - g.l > h) Object.assign(g, nueva(true), { y: -g.l });
        const c = capas[g.a < 0.22 ? 0 : g.a < 0.32 ? 1 : 2];
        c.moveTo(g.x, g.y); c.lineTo(g.x + viento * 0.9, g.y - g.l * (0.8 + k * 0.6));
      }
      [0.16, 0.27, 0.36].forEach((a, i) => { ctx.strokeStyle = `rgb(${color} / ${a * (0.55 + k * 0.45)})`; ctx.stroke(capas[i]); });
      raf = requestAnimationFrame(cuadro);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = !!e?.isIntersecting;
      if (visible && !raf) { ultimo = 0; raf = requestAnimationFrame(cuadro); }
    });
    const ro = new ResizeObserver(medir);
    medir(); io.observe(cv); ro.observe(cv);
    return () => { io.disconnect(); ro.disconnect(); cancelAnimationFrame(raf); };
  }, [intensidad, color, quieto]);
  if (quieto) return null;
  return <canvas ref={ref} aria-hidden className={cn('pointer-events-none absolute inset-0 h-full w-full', className)} />;
}
