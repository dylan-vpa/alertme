import type { Nivel } from '@/lib/types';
import { NIVEL } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { Badge } from './badge';

// Cada nivel lleva color + forma + texto, para no depender solo del color (daltonismo, impresión en gris).
export function MarcaNivel({ nivel, className }: { nivel: Nivel; className?: string }) {
  const c = NIVEL[nivel].color;
  const s = 'size-2.5 shrink-0';
  const borde = { stroke: 'rgb(0 0 0 / .25)', strokeWidth: 0.6 };
  if (nivel === 'critico') return <svg viewBox="0 0 10 10" className={cn(s, className)} aria-hidden><path d="M5 0.6 9.6 9.2H0.4Z" fill={c} {...borde} /></svg>;
  if (nivel === 'alto') return <svg viewBox="0 0 10 10" className={cn(s, className)} aria-hidden><path d="M5 0.4 9.6 5 5 9.6 0.4 5Z" fill={c} {...borde} /></svg>;
  if (nivel === 'medio') return <svg viewBox="0 0 10 10" className={cn(s, className)} aria-hidden><rect x="1" y="1" width="8" height="8" rx="1.5" fill={c} {...borde} /></svg>;
  return <svg viewBox="0 0 10 10" className={cn(s, className)} aria-hidden><circle cx="5" cy="5" r="4.2" fill={c} {...borde} /></svg>;
}

export function EtiquetaNivel({ nivel, className, tam = 'md', sufijo, nombre }: { nivel: Nivel; className?: string; tam?: 'sm' | 'md'; sufijo?: string; nombre?: string }) {
  return (
    <Badge variant="outline" className={cn('gap-1.5 whitespace-nowrap font-medium', NIVEL[nivel].fondo, NIVEL[nivel].texto,
      tam === 'sm' ? 'h-5 px-1.5 text-xs' : 'h-6 px-2 text-[0.8125rem]', className)}>
      <MarcaNivel nivel={nivel} />
      {nombre ?? NIVEL[nivel].nombre}
      {sufijo && <span className="tabular-nums opacity-80">{sufijo}</span>}
    </Badge>
  );
}
