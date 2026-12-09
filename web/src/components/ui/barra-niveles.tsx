import type { Nivel } from '@/lib/types';
import { NIVEL, NIVELES } from '@/lib/dominio';
import { cn } from '@/lib/utils';

export function BarraNiveles({ por_nivel, className, alto = 'h-1.5' }: { por_nivel: Record<Nivel, number>; className?: string; alto?: string }) {
  const total = NIVELES.reduce((a, k) => a + (por_nivel[k] ?? 0), 0) || 1;
  return (
    <div className={cn('flex w-full gap-px overflow-hidden rounded-full bg-white/5', alto, className)}
      role="img" aria-label={NIVELES.map((k) => `${NIVEL[k].nombre}: ${por_nivel[k] ?? 0}`).join(', ')}>
      {NIVELES.map((k) => (por_nivel[k] ?? 0) > 0 && (
        <span key={k} className="h-full transition-[width] duration-500" style={{ width: `${(100 * por_nivel[k]) / total}%`, background: NIVEL[k].color }} />
      ))}
    </div>
  );
}
