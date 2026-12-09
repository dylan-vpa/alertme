import { CircleOff, MessageCircle, MessageSquareText, Phone, Send, Smartphone, type LucideIcon } from 'lucide-react';
import type { CanalNotificacion, ResultadoNotificacion } from '@/lib/types';
import { n } from '@/lib/dominio';
import { cn } from '@/lib/utils';

const ICONO: Record<CanalNotificacion, LucideIcon> = {
  whatsapp: MessageCircle, telegram: Send, sms: MessageSquareText, llamada: Phone, app: Smartphone, sin_canal: CircleOff,
};

/** Hogares por canal (conteo previo, sin envío) con su icono, y la línea «Conteo previo · vía ZommIA». */
export function CanalesNotificacion({ r, className }: { r: ResultadoNotificacion; className?: string }) {
  const filas = r.por_canal ?? Object.entries(r.canales).map(([nombre, hogares]) => ({ canal: 'sin_canal' as const, nombre, hogares, mensaje_formateado: null }));
  return (
    <div className={cn('space-y-1', className)}>
      <ul className="flex flex-wrap gap-x-3 gap-y-1">
        {filas.map((f) => {
          const Icono = r.por_canal ? ICONO[f.canal] ?? CircleOff : MessageCircle;
          return (
            <li key={f.canal + f.nombre} className={cn('inline-flex items-center gap-1', f.hogares === 0 && 'opacity-50')} title={f.mensaje_formateado ?? undefined}>
              <Icono className="size-3.5 shrink-0" aria-hidden />
              <span>{f.nombre}</span>
              <span className="font-medium tabular-nums">{n(f.hogares)}</span>
            </li>
          );
        })}
      </ul>
      {(r.no_notificables_sin_canal ?? 0) > 0 && (
        <p className="inline-flex items-center gap-1"><CircleOff className="size-3.5 shrink-0" aria-hidden />
          <span className="font-medium tabular-nums">{n(r.no_notificables_sin_canal)}</span> sin canal digital: no notificables por mensaje (visita o alerta general)</p>
      )}
      <p className="text-[0.6875rem] opacity-70">{r.via ? `Conteo previo, sin envío · vía ${r.via}` : 'Conteo previo, sin envío'}</p>
    </div>
  );
}
