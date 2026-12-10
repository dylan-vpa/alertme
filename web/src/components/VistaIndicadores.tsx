import { useState } from 'react';
import { Baby, PersonStanding, Accessibility, CheckCircle2 } from 'lucide-react';
import type { Datos } from '@/App';
import type { Rol } from '@/lib/types';
import { NIVEL, NIVELES, n } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { MarcaNivel } from './ui/nivel';
import { ContextoMunicipal } from './ContextoMunicipal';
import { CifrasAnuales } from './CifrasAnuales';

export function VistaIndicadores({ rol, d }: { rol: Rol; d: Datos }) {
  const [unidad, setUnidad] = useState<'inmuebles' | 'personas'>('inmuebles');
  const ind = d.indicadores;
  if (!ind) return <div className="p-4 text-sm text-muted-foreground @2xl:p-6">Cargando indicadores…</div>;
  const { meta } = ind;
  const reduccion = meta.criticos_antes ? (meta.criticos_antes - meta.criticos_despues) / meta.criticos_antes : 0;
  const personasBajan = meta.personas_que_bajan;
  const max = Math.max(...NIVELES.flatMap((k) => [ind.por_nivel[k][unidad], ind.por_nivel_post[k][unidad]]), 1);

  return (
    <div className="scroll-fino absolute inset-0 overflow-y-auto bg-background">
      <div className="mx-auto max-w-6xl p-4 @2xl:p-6">
        <h1 className="text-xl font-semibold tracking-tight">Indicadores y meta</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{ind.meta.descripcion ?? 'Cómo queda el territorio si se aplica el plan completo.'}</p>

        {/* Meta */}
        <section className="mt-5 overflow-hidden rounded-xl border bg-card p-5 shadow-xs @3xl:p-7">
          <h2 className="text-[0.9375rem] font-medium text-menta">Meta de reducción</h2>
          <div className="mt-3 flex flex-wrap items-end gap-x-10 gap-y-5">
            <div className="flex items-end gap-4">
              <div>
                <div className="titulo num text-7xl leading-[.85] font-semibold text-critico @2xl:text-[5.5rem]">{meta.criticos_antes}</div>
                <div className="mt-2 text-sm text-tinta-2">inmuebles críticos hoy</div>
              </div>
              <svg viewBox="0 0 60 20" className="mb-9 w-14 text-tinta-3" aria-hidden><path d="M2 10h52m-8-7 8 7-8 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <div>
                <div className="titulo num text-7xl leading-[.85] font-semibold text-menta @2xl:text-[5.5rem]">{meta.criticos_despues}</div>
                <div className="mt-2 text-sm text-tinta-2">después del plan</div>
              </div>
            </div>
            <div className="mb-1 space-y-1">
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
                  {sigue ? <path d="M5 0.8 9.4 9H0.6Z" fill={NIVEL.critico.color} /> : <path d="M5 0.8 9.4 9H0.6Z" fill="none" stroke="var(--acento)" strokeWidth="1.2" />}
                </svg>
              );
            })}
          </div>
        </section>

        <div className="mt-5 grid gap-5 @5xl:grid-cols-[1.4fr_1fr]">
          {/* Antes / después por nivel */}
          <section className="rounded-xl border bg-card p-5 shadow-xs @3xl:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold tracking-tight">Por nivel, antes y después</h2>
              <div className="flex rounded-lg bg-muted p-1" role="radiogroup" aria-label="Unidad">
                {(['inmuebles', 'personas'] as const).map((u) => (
                  <button key={u} role="radio" aria-checked={unidad === u} onClick={() => setUnidad(u)}
                    className={cn('h-11 rounded-md px-3 text-xs capitalize outline-none focus-visible:ring-3 focus-visible:ring-ring/50 @3xl:h-7', unidad === u ? 'bg-background text-tinta shadow-sm' : 'text-tinta-3 hover:text-tinta-2')}>{u}</button>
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

          <div className="space-y-5">
            {/* @container: en tarjetas angostas (< 24rem, p. ej. ~1000 px con la barra lateral) los grupos se apilan en filas. */}
            <section className="@container rounded-xl border bg-card p-5 shadow-xs @3xl:p-6">
              <h2 className="text-base font-semibold tracking-tight">Personas vulnerables en crítico</h2>
              <p className="mt-0.5 text-xs text-tinta-3">Viven en inmuebles de nivel crítico: hoy → después del plan.</p>
              <ul className="mt-4 grid grid-cols-1 gap-3 @sm:mt-5 @sm:grid-cols-3">
                {([
                  [Baby, ind.criticos_vulnerables.menores_5, ind.criticos_vulnerables_post?.menores_5, 'menores de 5 años'],
                  [PersonStanding, ind.criticos_vulnerables.adultos_mayores, ind.criticos_vulnerables_post?.adultos_mayores, 'adultos mayores'],
                  [Accessibility, ind.criticos_vulnerables.discapacidad, ind.criticos_vulnerables_post?.discapacidad, 'con discapacidad'],
                ] as const).map(([Icono, v, post, t]) => (
                  <li key={t} className="flex items-center gap-3 @sm:block">
                    <Icono className="size-5 shrink-0 text-critico" />
                    <div className="flex shrink-0 items-baseline gap-1.5 @sm:mt-2">
                      <span className={cn('titulo num font-semibold', post === undefined ? 'text-3xl @sm:text-4xl' : 'text-xl text-tinta-3 line-through decoration-1 @sm:text-2xl')}>{n(v)}</span>
                      {post !== undefined && <><span className="text-tinta-3" aria-hidden>→</span><span className="titulo num text-3xl font-semibold @sm:text-4xl">{n(post)}</span><span className="sr-only">después del plan</span></>}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs leading-snug text-tinta-2">{t}</div>
                      {post !== undefined && v > 0 && <div className={cn('num mt-0.5 text-xs', post < v ? 'text-menta' : 'text-tinta-3')}>−{Math.round(((v - post) / v) * 100)} %</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-xl border bg-card p-5 shadow-xs @3xl:p-6">
              <h2 className="text-base font-semibold tracking-tight">Limpieza de datos</h2>
              <ul className="mt-3 divide-y">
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
        <CifrasAnuales rol={rol} />
        <ContextoMunicipal rol={rol} />
      </div>
    </div>
  );
}
