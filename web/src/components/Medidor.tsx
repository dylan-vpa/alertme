import { useEffect, useState } from 'react';
import type { Nivel } from '@/lib/types';
import { NIVEL } from '@/lib/dominio';

// Medidor de 0 a 100 en arco de 240°, con las cuatro franjas de nivel marcadas en el riel.
const A0 = 150, BARRIDO = 240;
const punto = (cx: number, cy: number, r: number, a: number) => {
  const rad = ((a - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
};
const arco = (cx: number, cy: number, r: number, desde: number, hasta: number) => {
  const [x1, y1] = punto(cx, cy, r, desde), [x2, y2] = punto(cx, cy, r, hasta);
  return `M${x1} ${y1} A${r} ${r} 0 ${hasta - desde > 180 ? 1 : 0} 1 ${x2} ${y2}`;
};

export function Medidor({ puntaje, nivel, rangos, tam = 168 }: { puntaje: number; nivel: Nivel; rangos?: Record<Nivel, [number, number]>; tam?: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setV(puntaje); return; }
    let raf = 0; const t0 = performance.now();
    const paso = (t: number) => {
      const k = Math.min(1, (t - t0) / 700); const e = 1 - Math.pow(1 - k, 3);
      setV(puntaje * e); if (k < 1) raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, [puntaje]);
  const c = 50, r = 42;
  const a = (p: number) => A0 + (BARRIDO * p) / 100 - 360 * Math.floor((A0 + (BARRIDO * p) / 100) / 360);
  const r0 = rangos ?? { bajo: [0, 25], medio: [25, 50], alto: [50, 75], critico: [75, 100] };
  const franjas: [number, number, Nivel][] = (['bajo', 'medio', 'alto', 'critico'] as Nivel[]).map((k) => [r0[k][0], r0[k][1], k]);
  const fin = A0 + (BARRIDO * v) / 100;
  return (
    <div className="relative" style={{ width: tam, height: tam * 0.86 }}>
      <svg viewBox="0 0 100 86" className="absolute inset-0 h-full w-full overflow-visible" role="img" aria-label={`Puntaje ${puntaje} de 100, nivel ${NIVEL[nivel].nombre}`}>
        {franjas.map(([d, h, k]) => (
          <path key={k} d={arco(c, c, r + 6.5, A0 + (BARRIDO * d) / 100 + 0.8, A0 + (BARRIDO * h) / 100 - 0.8)} stroke={NIVEL[k].color} strokeOpacity={k === nivel ? 0.9 : 0.25} strokeWidth="1.6" fill="none" strokeLinecap="round" />
        ))}
        <path d={arco(c, c, r, A0, A0 + BARRIDO)} stroke="rgb(255 255 255 / .07)" strokeWidth="7" fill="none" strokeLinecap="round" />
        {v > 0.5 && <path d={arco(c, c, r, A0, fin)} stroke={NIVEL[nivel].color} strokeWidth="7" fill="none" strokeLinecap="round" style={{ filter: `drop-shadow(0 0 6px ${NIVEL[nivel].color}66)` }} />}
        {(() => { const [x, y] = punto(c, c, r, a(v) ); return <circle cx={x} cy={y} r="2.2" fill="#06101d" />; })()}
      </svg>
      <div className="absolute inset-x-0 top-[34%] text-center">
        <div className="titulo num text-[52px] leading-none font-semibold" style={{ fontVariationSettings: '"wdth" 90' }}>{v >= puntaje - 0.05 ? puntaje.toLocaleString('es-CO', { maximumFractionDigits: 1 }) : Math.round(v)}</div>
        <div className="mt-1 text-xs text-tinta-3">de 100</div>
      </div>
    </div>
  );
}
