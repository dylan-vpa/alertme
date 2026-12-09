import { useState } from 'react';
import { Baby, PersonStanding, Accessibility, CheckCircle2 } from 'lucide-react';
import type { Datos } from '@/App';
import type { Rol } from '@/lib/types';
import { NIVEL, NIVELES, n } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { MarcaNivel } from './ui/nivel';

export function VistaIndicadores({ d }: { rol: Rol; d: Datos }) {
  const [unidad, setUnidad] = useState<'inmuebles' | 'personas'>('inmuebles');
  const ind = d.indicadores;
  if (!ind) return <div className="p-10 text-tinta-3">Cargando indicadores…</div>;
  const { meta } = ind;
  const reduccion = meta.criticos_antes ? (meta.criticos_antes - meta.criticos_despues) / meta.criticos_antes : 0;
  const personasBajan = meta.personas_que_bajan;
  const max = Math.max(...NIVELES.flatMap((k) => [ind.por_nivel[k][unidad], ind.por_nivel_post[k][unidad]]), 1);

  return (
    <div className="absolute inset-0 overflow-y-auto">
      <div className="mx-auto max-w-[1180px] px-5 py-8 lg:px-8">
        <h1 className="titulo text-3xl font-semibold">Indicadores y meta</h1>
        <p className="mt-1 max-w-2xl text-tinta-2">{ind.meta.descripcion ?? 'Cómo queda el territorio si se aplica el plan completo.'}</p>

        {/* Meta */}
        <section className="mt-8 overflow-hidden rounded-3xl border border-menta/20 bg-[radial-gradient(120%_140%_at_0%_0%,rgb(94_230_192/.12),transparent_55%),linear-gradient(180deg,var(--color-noche-850),var(--color-noche-900))] p-7 md:p-9">
          <h2 className="text-[15px] font-medium text-menta">Meta de reducción</h2>
          <div className="mt-3 flex flex-wrap items-end gap-x-10 gap-y-5">
            <div className="flex items-end gap-4">
              <div>
                <div className="titulo num text-[88px] leading-[.85] font-semibold text-critico" style={{ fontVariationSettings: '"wdth" 85' }}>{meta.criticos_antes}</div>
                <div className="mt-2 text-sm text-tinta-2">inmuebles críticos hoy</div>
              </div>
              <svg viewBox="0 0 60 20" className="mb-9 w-14 text-tinta-3" aria-hidden><path d="M2 10h52m-8-7 8 7-8 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <div>
                <div className="titulo num text-[88px] leading-[.85] font-semibold text-menta" style={{ fontVariationSettings: '"wdth" 85' }}>{meta.criticos_despues}</div>
                <div className="mt-2 text-sm text-tinta-2">después del plan</div>
              </div>
            </div>
            <div className="mb-1 space-y-1 border-l border-white/10 pl-6">
              <div className="titulo num text-4xl font-semibold">−{Math.round(reduccion * 100)} %</div>
              <div className="text-sm text-tinta-2"><span className="num text-tinta">{n(personasBajan)}</span> personas bajan al menos un nivel de riesgo</div>
            </div>
          </div>
          {/* Un símbolo por inmueble crítico: los que siguen en crítico quedan en rojo */}
          <div className="mt-7 flex flex-wrap gap-1" role="img" aria-label={`${meta.criticos_antes} inmuebles críticos, ${meta.criticos_despues} siguen en crítico después del plan`}>
            {Array.from({ length: meta.criticos_antes }, (_, i) => {
              const sigue = i < meta.criticos_despues;
              return (
                <svg key={i} viewBox="0 0 10 10" className="size-3.5" style={{ animation: `aparece 300ms ${i * 12}ms both` }}>
                  {sigue ? <path d="M5 0.8 9.4 9H0.6Z" fill={NIVEL.critico.color} /> : <path d="M5 0.8 9.4 9H0.6Z" fill="none" stroke="#5ee6c0" strokeWidth="1.2" />}
                </svg>
              );
            })}
          </div>
        </section>

        <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          {/* Antes / después por nivel */}
          <section className="rounded-2xl border border-white/6 bg-noche-900/60 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[17px] font-semibold">Por nivel, antes y después</h2>
              <div className="flex rounded-lg bg-noche-950/60 p-1" role="radiogroup" aria-label="Unidad">
                {(['inmuebles', 'personas'] as const).map((u) => (
                  <button key={u} role="radio" aria-checked={unidad === u} onClick={() => setUnidad(u)}
                    className={cn('h-7 rounded-md px-3 text-xs capitalize', unidad === u ? 'bg-noche-700 text-tinta' : 'text-tinta-3 hover:text-tinta-2')}>{u}</button>
                ))}
              </div>
            </div>
            <div className="mt-5 space-y-5">
              {NIVELES.map((k) => {
                const a = ind.por_nivel[k][unidad], b = ind.por_nivel_post[k][unidad];
                const dif = b - a;
                return (
                  <div key={k} className="grid grid-cols-[6.5rem_1fr_4.5rem] items-center gap-4">
                    <span className="flex items-center gap-2 text-sm"><MarcaNivel nivel={k} />{NIVEL[k].nombre}</span>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <div className="h-3 rounded-sm transition-[width] duration-700" style={{ width: `${(a / max) * 100}%`, background: NIVEL[k].color, opacity: 0.35 }} />
                        <span className="text-xs text-tinta-3 num">{n(a)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="h-3 rounded-sm transition-[width] duration-700" style={{ width: `${(b / max) * 100}%`, background: NIVEL[k].color }} />
                        <span className="text-xs num">{n(b)}</span>
                      </div>
                    </div>
                    <span className={cn('text-right text-sm num', dif < 0 ? 'text-menta' : dif > 0 ? 'text-tinta-2' : 'text-tinta-3')}>{dif > 0 ? '+' : dif < 0 ? '−' : ''}{n(Math.abs(dif))}</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-5 flex gap-5 text-xs text-tinta-3">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-tinta-3/40" /> Hoy</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm bg-tinta-2" /> Después del plan</span>
            </div>
          </section>

          <div className="space-y-6">
            <section className="rounded-2xl border border-white/6 bg-noche-900/60 p-6">
              <h2 className="text-[17px] font-semibold">Personas vulnerables en crítico</h2>
              <p className="mt-0.5 text-xs text-tinta-3">Viven hoy en inmuebles de nivel crítico.</p>
              <ul className="mt-5 grid grid-cols-3 gap-3">
                {([
                  [Baby, ind.criticos_vulnerables.menores_5, 'menores de 5 años'],
                  [PersonStanding, ind.criticos_vulnerables.adultos_mayores, 'adultos mayores'],
                  [Accessibility, ind.criticos_vulnerables.discapacidad, 'con discapacidad'],
                ] as const).map(([Icono, v, t]) => (
                  <li key={t}>
                    <Icono className="size-5 text-critico" />
                    <div className="titulo num mt-2 text-4xl font-semibold">{n(v)}</div>
                    <div className="text-xs leading-snug text-tinta-2">{t}</div>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-2xl border border-white/6 bg-noche-900/60 p-6">
              <h2 className="text-[17px] font-semibold">Limpieza de datos</h2>
              <ul className="mt-3 divide-y divide-white/5">
                {ind.calidad_datos.map((c) => (
                  <li key={c.regla} className="flex items-center gap-3 py-2 text-sm">
                    <CheckCircle2 className="size-4 shrink-0 text-menta" />
                    <span className="flex-1 first-letter:uppercase">{c.regla}</span>
                    <span className="num text-tinta-2">{n(c.filas)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
