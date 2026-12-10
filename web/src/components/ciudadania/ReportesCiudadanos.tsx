import { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, CircleHelp, ImageIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ciudadania, type ReporteCiudadano } from '@/lib/ciudadania';

const ESTADO = {
  verificado: { texto: 'Verificado', Icono: CircleCheck, clase: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200' },
  dudoso: { texto: 'Dudoso', Icono: CircleAlert, clase: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200' },
  sin_verificar: { texto: 'Sin verificar', Icono: CircleHelp, clase: 'border-border bg-muted text-muted-foreground' },
} as const;
const ORIGEN: Record<string, string> = { web: 'Web', whatsapp: 'WhatsApp', sms: 'SMS', chat: 'SMS', telegram: 'Telegram' };
const fecha = (s: string) => new Date(s).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Bogota' });

/** Reportes ciudadanos (web, WhatsApp, SMS, Telegram) con la validación automática de la foto y la ubicación. */
export function ReportesCiudadanos({ revision = 0 }: { revision?: number }) {
  const [lista, setLista] = useState<ReporteCiudadano[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let vigente = true;
    ciudadania.reportes().then((x) => { if (vigente) { setLista([...x].reverse().slice(0, 40)); setError(null); } }, (e: Error) => { if (vigente) setError(e.message); });
    return () => { vigente = false; };
  }, [revision]);
  const n = (e: keyof typeof ESTADO) => lista?.filter((r) => (r.verificacion?.estado ?? 'sin_verificar') === e).length ?? 0;

  return (
    <section className="rounded-xl border bg-card" aria-labelledby="reportes-t">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-3 py-2.5">
        <h3 id="reportes-t" className="text-sm font-medium">Reportes ciudadanos <span className="font-normal text-muted-foreground">· {lista?.length ?? 0} recientes</span></h3>
        <p className="text-xs text-muted-foreground">{n('verificado')} verificados · {n('dudoso')} dudosos · {n('sin_verificar')} sin verificar</p>
      </div>
      {error && <p role="alert" className="px-3 py-2 text-sm text-destructive">{error}</p>}
      {lista?.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">Todavía no hay reportes.</p>}
      <ul className="divide-y">
        {lista?.map((r) => {
          const v = ESTADO[r.verificacion?.estado ?? 'sin_verificar'];
          return (
            <li key={r.radicado} className="px-3 py-2.5 text-sm">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium', v.clase)}><v.Icono className="size-3.5" aria-hidden />{v.texto}</span>
                  <span className="font-medium">{r.tipo_texto}</span>
                  <span className="text-muted-foreground">· {r.barrio} · {ORIGEN[r.origen ?? 'web'] ?? r.origen} · {fecha(r.fecha)}</span>
                  {r.fotoId && <ImageIcon className="size-3.5 text-muted-foreground" aria-label="Con foto" />}
                </summary>
                <div className="mt-2 grid gap-1.5 pl-1">
                  <p className="font-mono text-xs text-muted-foreground">{r.radicado}</p>
                  {r.descripcion && <p className="text-pretty">«{r.descripcion}»</p>}
                  {r.verificacion ? (
                    <>
                      <p className="text-xs text-muted-foreground">{r.verificacion.resumen}</p>
                      <ul className="list-disc pl-5 text-xs text-muted-foreground">{r.verificacion.motivos.map((m) => <li key={m}>{m}</li>)}</ul>
                    </>
                  ) : <p className="text-xs text-muted-foreground">Reporte anterior a la validación automática.</p>}
                  {r.fotoId && <a className="w-fit text-xs underline underline-offset-4" href={`/api/fotos/${r.fotoId}/imagen`} target="_blank" rel="noreferrer">Ver la foto (sin metadata)</a>}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
