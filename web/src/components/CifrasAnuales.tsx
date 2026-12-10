// «Indicadores y meta» por año: el histórico de emergencias (muestra del reto), el año en curso y la proyección de los
// próximos años sin plan y con el plan ejecutado por etapas. Cada bloque dice de dónde sale su cifra.
import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { api } from '@/lib/api';
import type { Rol, SerieAnual } from '@/lib/types';
import { n } from '@/lib/dominio';
import { cn } from '@/lib/utils';

const mill = (x: number) => `${Math.round(x / 1e6).toLocaleString('es-CO')} M`;
const Etiqueta = ({ tipo }: { tipo: 'muestra' | 'hoy' | 'proyeccion' | 'real' }) => (
  <span className={cn('rounded-full px-2 py-0.5 text-[0.6875rem] font-medium',
    tipo === 'muestra' ? 'bg-muted text-tinta-2' : tipo === 'hoy' ? 'bg-critico/10 text-critico' : tipo === 'proyeccion' ? 'bg-menta/10 text-menta' : 'bg-sky-500/10 text-sky-700 dark:text-sky-300')}>
    {tipo === 'muestra' ? 'Muestra sintética' : tipo === 'hoy' ? 'Ahora' : tipo === 'proyeccion' ? 'Proyección' : 'Dato real'}
  </span>
);

export function CifrasAnuales({ rol }: { rol: Rol }) {
  const [s, setS] = useState<SerieAnual | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let vivo = true;
    api.serieAnual(rol).then((r) => { if (vivo) setS(r); }).catch(() => { if (vivo) setError(true); });
    return () => { vivo = false; };
  }, [rol]);
  if (error) return null;
  if (!s) return <section className="mt-5 rounded-xl border bg-card p-5 text-sm text-tinta-3 shadow-xs">Cargando cifras por año…</section>;

  // Una barra por año: el histórico, el año en curso y los años proyectados (sin plan en tenue, con plan sólido).
  const filas = [
    ...s.historico.map((a) => ({ anio: a.anio, tipo: 'muestra' as const, valor: a.personas_afectadas, sin: null as number | null, emerg: a.emergencias })),
    { anio: s.ahora.anio, tipo: 'hoy' as const, valor: s.ahora.personas_afectadas, sin: null, emerg: s.ahora.emergencias },
    ...s.proyeccion.map((p) => ({ anio: p.anio, tipo: 'proyeccion' as const, valor: p.con_plan.personas_afectadas, sin: p.sin_plan.personas_afectadas, emerg: p.emergencias_esperadas })),
  ];
  const max = Math.max(...filas.map((f) => Math.max(f.valor, f.sin ?? 0)), 1);
  const ultima = s.proyeccion.at(-1);

  return (
    <section className="mt-5 rounded-xl border bg-card p-5 shadow-xs @3xl:p-6" aria-labelledby="cifras-anuales">
      <h2 id="cifras-anuales" className="text-base font-semibold tracking-tight">Cifras por año: histórico, ahora y lo que viene</h2>
      <p className="mt-0.5 max-w-3xl text-xs text-tinta-3">Personas afectadas por emergencias cada año. Para los años que vienen, la barra tenue es lo que pasa si no se hace nada y la sólida, con el plan ejecutado por etapas.</p>

      <div className="mt-5 grid gap-3 @3xl:grid-cols-3">
        <div className="rounded-lg border p-4">
          <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">Histórico {s.historico[0]?.anio}–{s.historico.at(-1)?.anio}</span><Etiqueta tipo="muestra" /></div>
          <div className="titulo num mt-2 text-3xl font-semibold">{n(Math.round(s.promedio.personas_afectadas))}</div>
          <div className="text-xs text-tinta-2">personas afectadas por año en promedio, en <span className="num">{String(s.promedio.emergencias).replace('.', ',')}</span> emergencias</div>
        </div>
        <div className="rounded-lg border p-4">
          <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{s.ahora.anio}{s.ahora.hasta ? ` (hasta ${s.ahora.hasta.slice(8, 10)}/${s.ahora.hasta.slice(5, 7)})` : ''}</span><Etiqueta tipo="hoy" /></div>
          <div className="titulo num mt-2 text-3xl font-semibold">{n(s.ahora.personas_afectadas)}</div>
          <div className="text-xs text-tinta-2">personas afectadas en <span className="num">{s.ahora.emergencias}</span> emergencias; hoy hay <span className="num">{s.ahora.criticos}</span> inmuebles críticos</div>
        </div>
        {ultima && (
          <div className="rounded-lg border p-4">
            <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{s.proyeccion[0].anio}–{ultima.anio}</span><Etiqueta tipo="proyeccion" /></div>
            <div className="titulo num mt-2 text-3xl font-semibold text-menta">−{n(s.resumen.personas_afectadas_evitadas)}</div>
            <div className="text-xs text-tinta-2">personas afectadas que se evitan en {s.resumen.anios} años, invirtiendo unos <span className="num">{mill(s.resumen.inversion_por_anio_cop)}</span> de pesos por año; en {ultima.anio} quedan <span className="num">{ultima.con_plan.criticos}</span> críticos</div>
          </div>
        )}
      </div>

      <div className="mt-6 flex h-44 items-end gap-1.5 @3xl:gap-2" role="img" aria-label="Personas afectadas por año: histórico, año en curso y proyección con y sin plan">
        {filas.map((f) => (
          <div key={f.anio} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${f.anio}: ${n(Math.round(f.valor))} personas afectadas${f.sin != null ? ` con el plan (${n(Math.round(f.sin))} sin plan)` : ''}; ${String(f.emerg).replace('.', ',')} emergencias`}>
            <span className="num text-[0.625rem] text-tinta-3">{n(Math.round(f.valor))}</span>
            <div className="relative w-full flex-1">
              {f.sin != null && <div className="absolute inset-x-0 bottom-0 rounded-t-sm bg-critico/20" style={{ height: `${(f.sin / max) * 100}%` }} />}
              <div className={cn('absolute inset-x-[15%] bottom-0 rounded-t-sm', f.tipo === 'muestra' ? 'bg-tinta-3/50' : f.tipo === 'hoy' ? 'bg-critico' : 'bg-menta')} style={{ height: `${(f.valor / max) * 100}%` }} />
            </div>
            <span className={cn('num text-[0.625rem]', f.tipo === 'hoy' ? 'font-semibold text-tinta' : 'text-tinta-3')}>{String(f.anio).slice(2)}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-tinta-3">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-tinta-3/50" /> Histórico (muestra)</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-critico" /> {s.ahora.anio}, hasta hoy</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-critico/20" /> Sin plan</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-menta" /> Con el plan por etapas</span>
      </div>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <thead><tr className="border-b text-left text-xs text-tinta-3"><th className="py-2 font-normal">Año</th><th className="font-normal">Emergencias esperadas</th><th className="font-normal">Afectados sin plan</th><th className="font-normal">Afectados con plan</th><th className="font-normal">Críticos con plan</th><th className="font-normal">Inversión acumulada</th></tr></thead>
          <tbody>
            {s.proyeccion.map((p) => (
              <tr key={p.anio} className="border-b last:border-0">
                <td className="py-2 num font-medium">{p.anio}</td>
                <td className="num">{String(p.emergencias_esperadas).replace('.', ',')}</td>
                <td className="num">{n(Math.round(p.sin_plan.personas_afectadas))}</td>
                <td className="num text-menta">{n(Math.round(p.con_plan.personas_afectadas))}</td>
                <td className="num">{p.con_plan.criticos} <span className="text-tinta-3">de {p.sin_plan.criticos}</span></td>
                <td className="num">{mill(p.con_plan.inversion_acumulada_cop)} <span className="text-tinta-3">({p.con_plan.avance_pct} %)</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-5 rounded-lg bg-muted/50 p-4">
        <div className="flex items-center gap-2 text-sm font-medium">Lo que ya pasó en la región <Etiqueta tipo="real" /></div>
        <ul className="mt-2 space-y-1.5 text-sm">
          {s.referencias_reales.map((r) => (
            <li key={r.cifra} className="text-tinta-2">{r.cifra}. <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-xs text-tinta-3 underline underline-offset-2 hover:text-tinta">{r.fuente}<ExternalLink className="size-3" /></a></li>
          ))}
        </ul>
      </div>
      <p className="mt-3 text-xs text-tinta-3">{s.origen.historico} {s.origen.proyeccion}</p>
    </section>
  );
}
