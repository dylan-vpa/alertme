import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

type Variante = 'primario' | 'secundario' | 'fantasma' | 'alerta';
const estilos: Record<Variante, string> = {
  primario: 'bg-menta text-noche-950 hover:bg-[#7cf0cf] active:bg-menta-hondo font-semibold',
  secundario: 'bg-noche-700/70 text-tinta hover:bg-noche-600 border border-white/8',
  fantasma: 'text-tinta-2 hover:text-tinta hover:bg-white/5',
  alerta: 'bg-alerta text-noche-950 hover:brightness-110 font-semibold',
};

export const Boton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; tam?: 'sm' | 'md' }>(
  ({ className, variante = 'secundario', tam = 'md', ...p }, ref) => (
    <button
      ref={ref}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg transition-colors disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap',
        tam === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm',
        estilos[variante], className,
      )}
      {...p}
    />
  ),
);
Boton.displayName = 'Boton';
