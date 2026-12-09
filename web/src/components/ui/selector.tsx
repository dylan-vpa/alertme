import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Selector({ etiqueta, valor, alCambiar, opciones, todas = 'Todas', className }: {
  etiqueta: string; valor: string; alCambiar: (v: string) => void;
  opciones: { valor: string; texto: string }[]; todas?: string; className?: string;
}) {
  const activo = !!valor;
  return (
    <label className={cn('group relative flex min-w-0 flex-col gap-1', className)}>
      <span className="text-xs text-tinta-3">{etiqueta}</span>
      <span className="relative">
        <select
          value={valor}
          onChange={(e) => alCambiar(e.target.value)}
          className={cn('h-9 w-full appearance-none truncate rounded-lg border bg-noche-850 pr-8 pl-3 text-sm outline-none transition-colors',
            'focus-visible:border-menta/60', activo ? 'border-menta/40 text-tinta' : 'border-white/8 text-tinta-2 hover:border-white/15')}
        >
          <option value="">{todas}</option>
          {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.texto}</option>)}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-tinta-3" />
      </span>
    </label>
  );
}
