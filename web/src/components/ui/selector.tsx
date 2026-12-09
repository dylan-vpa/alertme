import { useId } from 'react';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

// Radix Select no admite el valor vacío: se usa un centinela para "Todas".
const TODAS = '__todas__';

export function Selector({ etiqueta, valor, alCambiar, opciones, todas = 'Todas', className }: {
  etiqueta: string; valor: string; alCambiar: (v: string) => void;
  opciones: { valor: string; texto: string }[]; todas?: string; className?: string;
}) {
  const id = useId();
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">{etiqueta}</label>
      <Select value={valor || TODAS} onValueChange={(v) => alCambiar(v === TODAS ? '' : v)}>
        <SelectTrigger id={id} className={cn('w-full min-w-0 bg-background', valor && 'border-acento/50')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" className="max-h-72">
          <SelectItem value={TODAS}>{todas}</SelectItem>
          {opciones.map((o) => <SelectItem key={o.valor} value={o.valor}>{o.texto}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}
