import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';

// Adaptador de los botones antiguos al Button de shadcn.
type Variante = 'primario' | 'secundario' | 'fantasma' | 'alerta';
const variante = { primario: 'default', secundario: 'outline', fantasma: 'ghost', alerta: 'default' } as const;

export const Boton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; tam?: 'sm' | 'md' }>(
  ({ className, variante: v = 'secundario', tam = 'md', ...p }, ref) => (
    <Button
      ref={ref}
      variant={variante[v]}
      size={tam === 'sm' ? 'default' : 'lg'}
      className={cn(tam === 'md' && 'h-10 px-4', v === 'alerta' && 'bg-amber-600 text-white hover:bg-amber-700', className)}
      {...p}
    />
  ),
);
Boton.displayName = 'Boton';
