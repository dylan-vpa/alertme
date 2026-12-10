import { useEffect, useMemo, useState } from 'react';
import { Sparkles, ChevronDown, Waves, MountainSnow, Flame, Baby, PersonStanding, Accessibility } from 'lucide-react';
import type { Datos } from '@/App';
import type { Rol, ZonaPlan } from '@/lib/types';
import { AMENAZA, MEDIDA, cop, n } from '@/lib/dominio';
import { useIA } from '@/lib/useIA';
import { cn } from '@/lib/utils';
import { Boton } from './ui/boton';
import { Card, CardContent } from './ui/card';
import { RespuestaIA } from './RespuestaIA';
import { BotonDescarga } from './ui/boton-descarga';

const ICONO = { inundacion: Waves, deslizamiento: MountainSnow, incendio_forestal: Flame } as const;
const TONO_MEDIDA: Record<string, string> = {
  reubicar: 'text-red-800 bg-red-50 border-red-200',
  mitigar: 'text-orange-800 bg-orange-50 border-orange-200',
  vigilar: 'text-yellow-900 bg-yellow-50 border-yellow-300',
  comunicar: 'text-blue-800 bg-blue-50 border-blue-200',
};

// `zona`: abre esa zona y la trae a la vista (panel abierto desde el chat). `alZona`: avisa al abrir una zona (el mapa vuela a ella).
export function VistaPlan({ rol, d, zona, alZona }: { rol: Rol; d: Datos; zona?: string | null; alZona?: (id: string) => void }) {
  const [abierta, setAbierta] = useState<string | null>(zona ?? null);
  useEffect(() => {
    if (!zona) return;
    setAbierta(zona);
    requestAnimationFrame(() => document.getElementById(`plan-${zona}`)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  }, [zona, d.plan.length]);
  const tot = useMemo(() => d.plan.reduce((a, z) => ({
    costo: a.costo + z.costo_total_cop, criticos: a.criticos + z.criticos, post: a.post + z.criticos_post, personas: a.personas + z.personas,
  }), { costo: 0, criticos: 0, post: 0, personas: 0 }), [d.plan]);
  const maxCrit = Math.max(1, ...d.plan.map((z) => z.criticos));

  return (
    <div className="scroll-fino absolute inset-0 overflow-y-auto bg-background">
      <div className="mx-auto max-w-6xl space-y-5 p-4 @2xl:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
          <h1 className="text-xl font-semibold tracking-tight">Plan de prevención por zona</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Las zonas van en el orden en que conviene intervenirlas. Cada una lleva la medida principal, a quién cubre, cuánto cuesta y la regla que justifica el orden.</p>
          </div>
          {(rol === 'funcionario' || rol === 'campo') && <BotonDescarga variante="primario" ruta="/api/documentos/plan" rol={rol} nombre="plan-de-prevencion-territorial">Descargar plan completo (PDF)</BotonDescarga>}
        </div>
        <dl className="grid gap-3 @2xl:grid-cols-3">
          <Card size="sm" className="shadow-xs"><CardContent><dt className="text-xs text-muted-foreground">Inmuebles críticos</dt><dd className="num text-2xl font-semibold"><span className="text-critico">{n(tot.criticos)}</span><span className="mx-1.5 text-tinta-3">→</span><span className="text-menta">{n(tot.post)}</span></dd></CardContent></Card>
          <Card size="sm" className="shadow-xs"><CardContent><dt className="text-xs text-muted-foreground">Personas en las zonas</dt><dd className="num text-2xl font-semibold">{n(tot.personas)}</dd></CardContent></Card>
          <Card size="sm" className="shadow-xs"><CardContent><dt className="text-xs text-muted-foreground">Costo total estimado</dt><dd className="num text-2xl font-semibold">{cop(tot.costo)}</dd></CardContent></Card>
        </dl>

        <ol className="space-y-3">
          {d.plan.map((z) => (
            <FilaZona key={z.id_zona} z={z} rol={rol} maxCrit={maxCrit} abierta={abierta === z.id_zona} alAlternar={() => { if (abierta !== z.id_zona) alZona?.(z.id_zona); setAbierta(abierta === z.id_zona ? null : z.id_zona); }} />
          ))}
        </ol>
      </div>
    </div>
  );
}

function FilaZona({ z, rol, maxCrit, abierta, alAlternar }: { z: ZonaPlan; rol: Rol; maxCrit: number; abierta: boolean; alAlternar: () => void }) {
  const ia = useIA('plan-zona', rol);
  const Icono = ICONO[z.tipo_amenaza as keyof typeof ICONO] ?? Waves;
  const vul = z.personas_vulnerables_criticas;
  const escribiendo = ia.estado === 'pensando' || ia.estado === 'escribiendo';

  return (
    <li id={`plan-${z.id_zona}`} className={cn('scroll-mt-3 overflow-hidden rounded-xl border bg-card shadow-xs transition-colors', abierta ? 'border-foreground/15' : 'hover:bg-muted/40')}>
      <button onClick={alAlternar} aria-expanded={abierta} className="grid min-h-11 w-full rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-4 p-4 text-left @5xl:grid-cols-[3.5rem_minmax(0,1.6fr)_7rem_minmax(0,1.3fr)_7rem_1.5rem] @5xl:p-5">
        <span className={cn('titulo num text-4xl leading-none font-semibold', z.orden <= 3 ? 'text-tinta' : 'text-tinta-3')}>{z.orden}</span>
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-xs text-tinta-3"><Icono className="size-3.5" />{AMENAZA[z.tipo_amenaza] ?? z.tipo_amenaza}, {z.localidad.replace('Localidad ', '')}</span>
          <span className="mt-0.5 block truncate text-base font-semibold tracking-tight">{z.nombre_zona}</span>
          <span className="block truncate text-xs text-tinta-3">{z.barrios.join(', ')}</span>
          {/* Resumen compacto bajo el nombre cuando no caben las columnas (móvil y tablet) */}
          <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs @5xl:hidden">
            <span className={cn('whitespace-nowrap rounded-full border px-2 py-0.5 font-medium', TONO_MEDIDA[z.medida_principal])}>{MEDIDA[z.medida_principal]?.nombre ?? z.medida_principal}</span>
            <span className="num whitespace-nowrap"><span className="text-critico">{z.criticos}</span><span className="text-tinta-3"> → </span><span className="text-menta">{z.criticos_post}</span><span className="text-tinta-3"> críticos</span></span>
            <span className="num whitespace-nowrap font-medium">{cop(z.costo_total_cop)}</span>
          </span>
        </span>
        <span className={cn('justify-self-start whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium @max-5xl:hidden', TONO_MEDIDA[z.medida_principal])}>{MEDIDA[z.medida_principal]?.nombre ?? z.medida_principal}</span>
        <span className="@max-5xl:hidden">
          <span className="flex items-baseline gap-2 text-sm num">
            <span className="text-critico">{z.criticos}</span><span className="text-tinta-3">→</span><span className="text-menta">{z.criticos_post}</span>
            <span className="text-xs text-tinta-3">críticos</span>
            <span className="ml-auto text-xs text-tinta-3">{n(z.inmuebles)} inm., {n(z.personas)} pers.</span>
          </span>
          <span className="relative mt-1.5 block h-1.5 rounded-full bg-foreground/5">
            <span className="absolute inset-y-0 left-0 rounded-full bg-critico/35" style={{ width: `${(z.criticos / maxCrit) * 100}%` }} />
            <span className="absolute inset-y-0 left-0 rounded-full bg-menta" style={{ width: `${(z.criticos_post / maxCrit) * 100}%` }} />
          </span>
        </span>
        <span className="text-right @max-5xl:hidden"><span className="block titulo num text-lg">{cop(z.costo_total_cop)}</span><span className="text-xs text-tinta-3">costo</span></span>
        <ChevronDown className={cn('size-5 text-tinta-3 transition-transform', abierta && 'rotate-180')} />
      </button>

      {abierta && (
        <div className="animate-aparece px-4 pt-1 pb-5 @5xl:px-5 @5xl:pl-[5.75rem]">
          <div className="grid gap-6 @5xl:grid-cols-[1.3fr_1fr]">
            <div>
              <h3 className="text-xs text-tinta-3">Regla que justifica la medida y el orden</h3>
              <p className="mt-1 text-[0.9375rem] leading-relaxed">{z.regla}</p>
              {(vul.menores_5 + vul.adultos_mayores + vul.discapacidad) > 0 && (
                <div className="mt-4 flex flex-wrap gap-4 text-sm text-tinta-2">
                  <span className="text-xs text-tinta-3">En viviendas críticas:</span>
                  <span className="inline-flex items-center gap-1"><Baby className="size-4" /> {vul.menores_5} menores de 5</span>
                  <span className="inline-flex items-center gap-1"><PersonStanding className="size-4" /> {vul.adultos_mayores} adultos mayores</span>
                  <span className="inline-flex items-center gap-1"><Accessibility className="size-4" /> {vul.discapacidad} con discapacidad</span>
                </div>
              )}
              {z.umbral_lluvia_mm_h != null && <p className="mt-3 text-xs text-tinta-3">Umbral de alerta por lluvia: <span className="num text-tinta-2">{z.umbral_lluvia_mm_h} mm/h</span></p>}
            </div>
            <div>
              <h3 className="text-xs text-tinta-3">Medidas en la zona</h3>
              {z.medidas.length ? (
                <table className="mt-1 w-full text-sm">
                  <thead><tr className="text-left text-xs text-tinta-3"><th className="py-1.5 font-normal">Medida</th><th className="py-1.5 text-right font-normal">Inmuebles</th><th className="py-1.5 text-right font-normal">Personas</th><th className="py-1.5 text-right font-normal">Costo</th></tr></thead>
                  <tbody>
                    {z.medidas.map((m) => (
                      <tr key={m.medida} className="border-t">
                        <td className="py-1.5">{MEDIDA[m.medida]?.nombre ?? m.medida}</td>
                        <td className="py-1.5 text-right num">{n(m.inmuebles)}</td>
                        <td className="py-1.5 text-right num">{n(m.personas)}</td>
                        <td className="py-1.5 text-right num">{cop(m.costo_cop)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="mt-1 text-sm text-tinta-3">Aún sin desglose por medida.</p>}
            </div>
          </div>
          {(rol === 'funcionario' || rol === 'campo') && (
            <div className="mt-5"><BotonDescarga ruta={`/api/documentos/plan/${z.id_zona}`} rol={rol} nombre={`plan-${z.id_zona.toLowerCase()}`}>Descargar el plan de esta zona (PDF)</BotonDescarga></div>
          )}
          {rol === 'funcionario' && (
            <div className="mt-3">
              <Boton variante={ia.estado === 'inactivo' ? 'primario' : 'secundario'} tam="sm" disabled={escribiendo} onClick={() => ia.iniciar({ id_zona: z.id_zona })}>
                <Sparkles className="size-4" /> {escribiendo ? 'Escribiendo…' : ia.estado === 'listo' ? 'Justificar de nuevo' : 'Justificar con IA'}
              </Boton>
              <RespuestaIA ia={ia} className="mt-3 max-w-3xl" />
            </div>
          )}
        </div>
      )}
    </li>
  );
}
