import { Cpu, FileText } from 'lucide-react';
import type { EstadoIA } from '@/lib/useIA';
import { cn } from '@/lib/utils';

export function RespuestaIA({ ia, className }: { ia: EstadoIA; className?: string }) {
  if (ia.estado === 'inactivo') return null;
  const vivo = ia.estado === 'pensando' || ia.estado === 'escribiendo';
  return (
    <div className={cn('animate-aparece rounded-xl border border-menta/20 bg-gradient-to-b from-menta/[.06] to-transparent p-4', className)} aria-live="polite" aria-busy={vivo}>
      <div className="mb-2.5 flex items-center gap-2 text-xs text-tinta-3">
        <Cpu className="size-3.5 text-menta" />
        <span className="text-tinta-2">{ia.origen === 'respaldo' ? 'Texto de respaldo, sin IA' : 'Qwen3 1.7B en este equipo'}</span>
        {ia.estado === 'pensando' && <span className="animate-pulso">leyendo el modelo de riesgo…</span>}
        {ia.ms != null && <span className="ml-auto num">{(ia.ms / 1000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} s</span>}
      </div>
      {ia.estado === 'pensando' && !ia.texto ? (
        <div className="space-y-2" aria-hidden>
          {[92, 78, 60].map((w) => <div key={w} className="h-3 animate-pulso rounded bg-foreground/6" style={{ width: `${w}%` }} />)}
        </div>
      ) : (
        <p className="text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-tinta">
          {ia.texto}
          {vivo && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-cursor bg-menta" />}
        </p>
      )}
      {ia.error && <p className="mt-2 text-sm text-alerta">{ia.error}</p>}
      {ia.fuentes.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {ia.fuentes.map((f) => (
            <span key={f.n} className="inline-flex items-center gap-1 rounded-md bg-foreground/5 px-2 py-0.5 text-xs text-tinta-2">
              <FileText className="size-3" /> [{f.n}] {f.fuente}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
