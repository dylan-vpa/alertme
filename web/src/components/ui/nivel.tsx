import type { Nivel } from '@/lib/types';
import { NIVEL } from '@/lib/dominio';
import { cn } from '@/lib/utils';

// Cada nivel lleva color + forma + texto, para no depender solo del color.
export function MarcaNivel({ nivel, className }: { nivel: Nivel; className?: string }) {
  const c = NIVEL[nivel].color;
  const s = 'size-2.5 shrink-0';
  if (nivel === 'critico') return <svg viewBox="0 0 10 10" className={cn(s, className)} aria-hidden><path d="M5 0.6 9.6 9.2H0.4Z" fill={c} /></svg>;
  if (nivel === 'alto') return <svg viewBox="0 0 10 10" className={cn(s, className)} aria-hidden><path d="M5 0.4 9.6 5 5 9.6 0.4 5Z" fill={c} /></svg>;
  if (nivel === 'medio') return <svg viewBox="0 0 10 10" className={cn(s, className)} aria-hidden><rect x="1" y="1" width="8" height="8" rx="1.5" fill={c} /></svg>;
  return <svg viewBox="0 0 10 10" className={cn(s, className)} aria-hidden><circle cx="5" cy="5" r="4.2" fill={c} /></svg>;
}

export function EtiquetaNivel({ nivel, className, tam = 'md' }: { nivel: Nivel; className?: string; tam?: 'sm' | 'md' }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full font-medium', NIVEL[nivel].fondo, NIVEL[nivel].texto,
      tam === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-[13px]', className)}>
      <MarcaNivel nivel={nivel} />
      {NIVEL[nivel].nombre}
    </span>
  );
}
