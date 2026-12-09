import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis, YAxis } from 'recharts';
import { motion } from 'motion/react';
import {
  Accessibility, ArrowRight, Baby, BellRing, CloudRain, FileHeart, Flame, Lock, MountainSnow, PanelRightOpen,
  PersonStanding, Scissors, Send, ShieldOff, Waves, Download, Wrench,
} from 'lucide-react';
import type { Accion, LluviaZona, Propagacion, Tarjeta, ZonaResumen } from '@/lib/chat';
import type { Indicadores, InmuebleRiesgo, PorCategoria, ResultadoNotificacion, Rol, ZonaPlan } from '@/lib/types';
import { api } from '@/lib/api';
import { CanalesNotificacion } from '../CanalesNotificacion';
import { AMENAZA, CATEGORIA, CATEGORIAS, MEDIDA, NIVEL, NIVELES, cop, n, nombreNivel, pt } from '@/lib/dominio';
import { TarjetaCalidad, TarjetaChecklist, TarjetaFicha, TarjetaMiBarrio, TarjetaVisitas } from './TarjetasRoles';
import { cn } from '@/lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../ui/card';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '../ui/chart';
import { Separator } from '../ui/separator';
import { Alert, AlertDescription, AlertTitle } from '../ui/alert';
import { EtiquetaNivel } from '../ui/nivel';
import { Medidor } from '../Medidor';
import { FichaFamilia } from '../FichaFamilia';
import { BotonEscuchar } from './BotonesVoz';

export interface ContextoTarjeta {
  rol: Rol;
  alAccion: (a: Accion) => void;
  alInmueble?: (id: string) => void;
  alPreguntar: (texto: string) => void;
  alFicha?: (x: InmuebleRiesgo) => void;
  /** Abre la vista relacionada como panel sobre el mapa. */
  alAbrirPanel?: (id: string, params?: Record<string, string>) => void;
}

// Qué panel abre cada tarjeta (botón «Abrir panel»).
function panelDe(t: Tarjeta, rol: Rol): { id: string; params?: Record<string, string>; texto: string } | null {
  switch (t.tipo) {
    case 'plan': return t.datos?.id_zona ? { id: 'plan', params: { zona: t.datos.id_zona }, texto: 'Abrir el plan de la zona' } : null;
    case 'propagacion': return t.datos?.id_zona ? { id: 'plan', params: { zona: t.datos.id_zona }, texto: 'Abrir el plan de la zona' } : null;
    case 'indicadores': return { id: 'indicadores', texto: 'Abrir indicadores' };
    case 'lluvia': return { id: 'lluvia', texto: 'Abrir alerta por lluvia' };
    case 'calidad': return { id: 'calidad', texto: 'Abrir calidad de datos' };
    case 'zonas': case 'mi_barrio': return { id: 'mapa', texto: 'Abrir el mapa' };
    case 'inmueble': return rol === 'funcionario' ? { id: 'prioridad', texto: 'Abrir lista priorizada' } : null;
    default: return null;
  }
}

const ICONO = { inundacion: Waves, deslizamiento: MountainSnow, incendio_forestal: Flame } as const;
const TONO_MEDIDA: Record<string, string> = {
  reubicar: 'text-red-800 bg-red-50 border-red-200',
  mitigar: 'text-orange-800 bg-orange-50 border-orange-200',
  vigilar: 'text-yellow-900 bg-yellow-50 border-yellow-300',
  comunicar: 'text-blue-800 bg-blue-50 border-blue-200',
};

export function BadgeMedida({ medida, className }: { medida: string; className?: string }) {
  return <Badge variant="outline" className={cn('whitespace-nowrap', TONO_MEDIDA[medida], className)}>{MEDIDA[medida as keyof typeof MEDIDA]?.nombre ?? medida}</Badge>;
}

export function TarjetaChat({ t, ctx }: { t: Tarjeta; ctx: ContextoTarjeta }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}>
      {t.tipo === 'zonas' && <TarjetaZonas datos={t.datos} ctx={ctx} />}
      {t.tipo === 'inmueble' && ctx.rol === 'funcionario' && <TarjetaInmueble x={t.datos} ctx={ctx} />}
      {t.tipo === 'plan' && <TarjetaPlan z={t.datos} ctx={ctx} />}
      {t.tipo === 'indicadores' && <TarjetaIndicadores ind={t.datos} rol={ctx.rol} />}
      {t.tipo === 'lluvia' && <TarjetaLluvia datos={t.datos} ctx={ctx} />}
      {t.tipo === 'propagacion' && <TarjetaPropagacion p={t.datos} ctx={ctx} />}
      {t.tipo === 'visitas' && ctx.rol !== 'publico' && <TarjetaVisitas datos={t.datos ?? []} total={t.total} nombreZona={t.nombre_zona} ctx={ctx} />}
      {t.tipo === 'checklist' && ctx.rol !== 'publico' && t.datos?.inmueble && <TarjetaChecklist c={t.datos} ctx={ctx} />}
      {t.tipo === 'mi_barrio' && <TarjetaMiBarrio b={t.datos} ctx={ctx} />}
      {t.tipo === 'ficha' && ctx.rol === 'funcionario' && <TarjetaFicha x={t.datos} ctx={ctx} />}
      {t.tipo === 'calidad' && <TarjetaCalidad c={t.datos} />}
      {(() => {
        const p = ctx.alAbrirPanel && panelDe(t, ctx.rol);
        return p ? (
          <Button variant="ghost" size="sm" className="mt-1.5 h-8 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={() => ctx.alAbrirPanel!(p.id, p.params)}>
            <PanelRightOpen /> {p.texto}
          </Button>
        ) : null;
      })()}
      {t.tipo === 'aviso_privacidad' && (
        <Alert>
          <Lock />
          <AlertTitle>Datos protegidos</AlertTitle>
          <AlertDescription>{t.datos?.mensaje}</AlertDescription>
        </Alert>
      )}
    </motion.div>
  );
}

/* ---------- zonas ---------- */
function TarjetaZonas({ datos, ctx }: { datos: ZonaResumen[]; ctx: ContextoTarjeta }) {
  const criticos = ctx.rol === 'publico' ? 'con riesgo muy alto' : 'críticos';
  const orden = [...(datos ?? [])].sort((a, b) => a.orden - b.orden);
  const max = Math.max(1, ...orden.map((z) => z.criticos));
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{orden.length} zonas</CardTitle>
        <CardDescription>En el orden del plan. Toque una para verla en el mapa.</CardDescription>
      </CardHeader>
      <CardContent className="px-1.5">
        <ul>
          {orden.map((z, i) => (
            <motion.li key={z.id_zona} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.04 * i, duration: 0.22 }}>
              <button onClick={() => ctx.alAccion({ tipo: 'zona', id_zona: z.id_zona })}
                className="grid w-full grid-cols-[1.75rem_minmax(0,1fr)_auto] items-center gap-x-2 rounded-md px-1.5 py-2 text-left hover:bg-muted focus-visible:bg-muted">
                <span className="text-right text-xs tabular-nums text-muted-foreground">{z.orden}</span>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{z.nombre_zona}</span>
                  <span className="mt-1 flex items-center gap-2">
                    <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                      <span className="block h-full rounded-full" style={{ width: `${(z.criticos / max) * 100}%`, background: NIVEL.critico.color }} />
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground">{n(z.criticos)} {criticos} · {n(z.personas)} pers.</span>
                  </span>
                </span>
                <BadgeMedida medida={z.medida_principal} />
              </button>
            </motion.li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/* ---------- inmueble ---------- */
const confContrib = { aporte: { label: 'Puntos', color: 'var(--riesgo-critico)' } } satisfies ChartConfig;

export function GraficoContribuciones({ x }: { x: InmuebleRiesgo }) {
  const datos = x.contribuciones.slice(0, 7).map((c) => ({ etiqueta: c.etiqueta, valor: String(c.valor), aporte: Math.round(c.aporte * 10) / 10 }));
  return (
    <ChartContainer config={confContrib} className="aspect-auto w-full" style={{ height: datos.length * 30 + 8 }}>
      <BarChart data={datos} layout="vertical" margin={{ left: 0, right: 36, top: 0, bottom: 0 }} barCategoryGap={6}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="etiqueta" width={156} interval={0} tickLine={false} axisLine={false} tick={{ fontSize: 12, width: 400 }} tickFormatter={(v: string) => (v.length > 25 ? `${v.slice(0, 24).trimEnd()}…` : v)} />
        <ChartTooltip cursor={false} content={<ChartTooltipContent hideLabel={false} />} />
        <Bar dataKey="aporte" radius={4} isAnimationActive={!matchMedia('(prefers-reduced-motion: reduce)').matches}>
          {datos.map((d) => <Cell key={d.etiqueta} fill={d.aporte >= 0 ? NIVEL[x.nivel].color : NIVEL.bajo.color} />)}
          <LabelList dataKey="aporte" position="right" className="fill-foreground tabular-nums" fontSize={12} formatter={(v: unknown) => (Number(v) >= 0 ? `+${pt(Number(v))}` : `−${pt(Math.abs(Number(v)))}`)} />
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}

function TarjetaInmueble({ x, ctx }: { x: InmuebleRiesgo; ctx: ContextoTarjeta }) {
  const [ficha, setFicha] = useState(false);
  const cat = x.categoria_oficial ? CATEGORIA[x.categoria_oficial] : null;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="text-base">{x.barrio}</CardTitle>
        <CardDescription>{x.id_inmueble} · zona {x.id_zona} · puesto {n(x.posicion)}</CardDescription>
        <CardAction><EtiquetaNivel nivel={x.nivel} tam="sm" /></CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-4">
          <Medidor puntaje={x.puntaje} nivel={x.nivel} tam={112} />
          <dl className="min-w-0 flex-1 space-y-2 text-sm">
            {cat && (
              <div>
                <dt className="text-xs text-muted-foreground">Categoría oficial</dt>
                <dd><Badge variant="outline" className={cn('mt-0.5 whitespace-nowrap', cat.clase)}>{cat.nombre}</Badge></dd>
              </div>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <div><dt className="text-xs text-muted-foreground">Amenaza</dt><dd>{AMENAZA[x.tipo_amenaza]}, {x.nivel_amenaza}</dd></div>
              {x.fragilidad_sgc != null && <div><dt className="text-xs text-muted-foreground">Fragilidad SGC</dt><dd className="tabular-nums">{x.fragilidad_sgc.toLocaleString('es-CO', { maximumFractionDigits: 2 })}</dd></div>}
            </div>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1"><PersonStanding className="size-3.5" />{x.num_personas}</span>
              {x.menores_5 > 0 && <span className="inline-flex items-center gap-1"><Baby className="size-3.5" />{x.menores_5}</span>}
              {x.personas_discapacidad > 0 && <span className="inline-flex items-center gap-1"><Accessibility className="size-3.5" />{x.personas_discapacidad}</span>}
            </div>
          </dl>
        </div>

        {x.alertas_calidad?.length > 0 && <DatosCorregidos lista={x.alertas_calidad} />}

        <div>
          <p className="mb-2 text-xs font-medium text-muted-foreground">Qué sube el puntaje</p>
          <GraficoContribuciones x={x} />
        </div>

        <div className="rounded-lg border bg-muted/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Medida recomendada</span>
            <BadgeMedida medida={x.medida} />
          </div>
          {x.regla_medida === 'R1M' && <p className="mt-1.5 text-xs text-muted-foreground">Se reubica porque, aun con obra y mejoramiento, seguiría en riesgo alto (no mitigable).</p>}
          <div className="mt-2 flex items-center gap-3">
            <span className="text-2xl font-semibold tabular-nums" style={{ color: NIVEL[x.nivel].tinta }}>{pt(x.puntaje)}</span>
            <ArrowRight className="size-4 text-muted-foreground" />
            <span className="text-2xl font-semibold tabular-nums" style={{ color: NIVEL[x.nivel_post].tinta }}>{pt(x.puntaje_post)}</span>
            <EtiquetaNivel nivel={x.nivel_post} tam="sm" className="ml-auto" />
          </div>
        </div>
      </CardContent>
      <CardFooter className="gap-2 border-t pt-3">
        {ctx.alInmueble && <Button variant="outline" size="sm" onClick={() => ctx.alInmueble?.(x.id_inmueble)}><PanelRightOpen /> Detalle completo</Button>}
        <Button size="sm" onClick={() => setFicha(true)}><FileHeart /> Ficha para la familia</Button>
      </CardFooter>
      {ficha && <FichaFamilia x={x} alCerrar={() => setFicha(false)} />}
    </Card>
  );
}

/** Hallazgos de la validación de datos para un inmueble (alertas_calidad). */
export function DatosCorregidos({ lista }: { lista: string[] }) {
  return (
    <details className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm text-amber-950" open>
      <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-medium"><Wrench className="size-3.5" aria-hidden /> Datos corregidos ({lista.length})</summary>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed">{lista.map((a) => <li key={a}>{a}</li>)}</ul>
    </details>
  );
}

/* ---------- plan de una zona ---------- */
function BarraCategorias({ por, unidad = 'inmuebles' }: { por: PorCategoria; unidad?: 'inmuebles' | 'personas' }) {
  const total = CATEGORIAS.reduce((a, k) => a + (por[k]?.[unidad] ?? 0), 0) || 1;
  return (
    <div>
      <div className="flex h-2.5 w-full gap-px overflow-hidden rounded-full bg-muted" role="img"
        aria-label={CATEGORIAS.map((k) => `${CATEGORIA[k].nombre}: ${por[k]?.[unidad] ?? 0}`).join(', ')}>
        {CATEGORIAS.map((k) => (por[k]?.[unidad] ?? 0) > 0 && <span key={k} style={{ width: `${(100 * (por[k]?.[unidad] ?? 0)) / total}%`, background: CATEGORIA[k].color }} />)}
      </div>
      <ul className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        {CATEGORIAS.map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: CATEGORIA[k].color }} />
            <span className="truncate text-muted-foreground">{CATEGORIA[k].nombre}</span>
            <span className="ml-auto whitespace-nowrap tabular-nums">{n(por[k]?.[unidad] ?? 0)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TarjetaPlan({ z, ctx }: { z: ZonaPlan; ctx: ContextoTarjeta }) {
  const Icono = ICONO[z.tipo_amenaza as keyof typeof ICONO] ?? Waves;
  const publico = ctx.rol === 'publico';
  const vul = z.personas_vulnerables_criticas;
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><Icono className="size-3.5" /> Puesto {z.orden} del plan · {z.localidad.replace('Localidad ', '')}</CardDescription>
        <CardTitle className="text-base">{z.nombre_zona}</CardTitle>
        <CardAction><BadgeMedida medida={z.medida_principal} /></CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-3 gap-3">
          <div><dt className="text-xs text-muted-foreground">{publico ? 'Riesgo muy alto' : 'Críticos'}</dt><dd className="text-lg font-semibold tabular-nums whitespace-nowrap"><span style={{ color: NIVEL.critico.tinta }}>{z.criticos}</span> <span className="text-muted-foreground">→</span> <span className="text-acento">{z.criticos_post}</span></dd></div>
          <div><dt className="text-xs text-muted-foreground">Personas</dt><dd className="text-lg font-semibold tabular-nums">{n(z.personas)}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Costo</dt><dd className="text-lg font-semibold tabular-nums whitespace-nowrap">{cop(z.costo_total_cop)}</dd></div>
        </dl>
        {z.medidas.length > 0 && (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 font-normal">Medida</th><th className="py-1 text-right font-normal">Inmuebles</th><th className="py-1 text-right font-normal">Personas</th><th className="py-1 text-right font-normal">Costo</th></tr></thead>
            <tbody>
              {z.medidas.map((m) => (
                <tr key={m.medida} className="border-t">
                  <td className="py-1.5">{MEDIDA[m.medida]?.nombre ?? m.medida}</td>
                  <td className="py-1.5 text-right tabular-nums">{n(m.inmuebles)}</td>
                  <td className="py-1.5 text-right tabular-nums">{n(m.personas)}</td>
                  <td className="py-1.5 text-right tabular-nums whitespace-nowrap">{cop(m.costo_cop)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {z.categorias_oficiales && !publico && (
          <div>
            <p className="mb-2 text-xs font-medium text-muted-foreground">Categoría oficial (Decreto 1807)</p>
            <BarraCategorias por={z.categorias_oficiales} />
          </div>
        )}
        {(vul.menores_5 + vul.adultos_mayores + vul.discapacidad) > 0 && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            En viviendas críticas:
            <span className="inline-flex items-center gap-1 text-foreground"><Baby className="size-3.5" />{vul.menores_5} menores de 5</span>
            <span className="inline-flex items-center gap-1 text-foreground"><PersonStanding className="size-3.5" />{vul.adultos_mayores} mayores</span>
            <span className="inline-flex items-center gap-1 text-foreground"><Accessibility className="size-3.5" />{vul.discapacidad}</span>
          </p>
        )}
        {z.alerta_temprana && <AlertaTemprana a={z.alerta_temprana} />}
        {!publico && (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">Regla que justifica el orden</summary>
            <p className="mt-2 leading-relaxed text-muted-foreground">{z.regla}</p>
          </details>
        )}
      </CardContent>
      <CardFooter className="gap-2 border-t pt-3">
        <Button variant="outline" size="sm" onClick={() => ctx.alAccion({ tipo: 'zona', id_zona: z.id_zona })}>Ver en el mapa</Button>
        {z.umbral_lluvia_mm_h != null && <Button variant="ghost" size="sm" onClick={() => ctx.alPreguntar(`¿Qué pasa si llueve ${z.umbral_lluvia_mm_h} mm?`)}><CloudRain /> Probar lluvia de {z.umbral_lluvia_mm_h} mm</Button>}
      </CardFooter>
    </Card>
  );
}

function AlertaTemprana({ a }: { a: NonNullable<ZonaPlan['alerta_temprana']> }) {
  return (
    <div className="flex gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
      <BellRing className="mt-0.5 size-3.5 shrink-0 text-amber-700" />
      <div>
        <p className="font-medium">Alerta temprana: {a.umbral_lluvia_mm_h} mm/h</p>
        <p className="mt-0.5">{a.accion}</p>
        <p className="mt-1 text-amber-800/80">{a.fuente}</p>
      </div>
    </div>
  );
}

/* ---------- indicadores ---------- */
const confInd = {
  hoy: { label: 'Hoy', color: '#a1a1aa' },
  despues: { label: 'Después del plan', color: 'var(--acento)' },
} satisfies ChartConfig;

function TarjetaIndicadores({ ind, rol }: { ind: Indicadores; rol: Rol }) {
  const publico = rol === 'publico';
  const [unidad, setUnidad] = useState<'inmuebles' | 'personas'>('inmuebles');
  const m = ind.meta;
  const red = m.criticos_antes ? Math.round(((m.criticos_antes - m.criticos_despues) / m.criticos_antes) * 100) : 0;
  const datos = NIVELES.map((k) => ({ nivel: nombreNivel(k, rol), hoy: ind.por_nivel[k][unidad], despues: ind.por_nivel_post[k][unidad] }));
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="text-base">Meta de reducción</CardTitle>
        <CardDescription>Cómo queda el territorio si se aplica el plan completo.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div className="flex items-end gap-3">
            <div><div className="text-4xl font-semibold tracking-tight tabular-nums" style={{ color: NIVEL.critico.tinta }}>{n(m.criticos_antes)}</div><div className="text-xs text-muted-foreground">{publico ? 'riesgo muy alto hoy' : 'críticos hoy'}</div></div>
            <ArrowRight className="mb-5 size-5 text-muted-foreground" />
            <div><div className="text-4xl font-semibold tracking-tight tabular-nums text-acento">{n(m.criticos_despues)}</div><div className="text-xs text-muted-foreground">después del plan</div></div>
          </div>
          <div className="border-l pl-4">
            <div className="text-2xl font-semibold tabular-nums whitespace-nowrap">−{red}&nbsp;%</div>
            <div className="text-xs text-muted-foreground"><span className="tabular-nums text-foreground">{n(m.personas_que_bajan)}</span> personas bajan de nivel</div>
          </div>
        </div>
        {(m.altos_y_criticos_despues != null || m.costo_total_cop) && (
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {m.altos_y_criticos_despues != null && <div><dt className="text-xs text-muted-foreground">{publico ? 'Riesgo alto o muy alto' : 'Altos y críticos'}</dt><dd className="font-medium tabular-nums">{n(m.altos_y_criticos_antes)} → {n(m.altos_y_criticos_despues)}</dd></div>}
            {m.costo_total_cop ? <div><dt className="text-xs text-muted-foreground">Costo del plan</dt><dd className="font-medium tabular-nums">{cop(m.costo_total_cop)}</dd></div> : null}
          </dl>
        )}
        <Separator />
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">Por nivel, antes y después</p>
            <div className="flex rounded-md bg-muted p-0.5 text-xs" role="radiogroup" aria-label="Unidad">
              {(['inmuebles', 'personas'] as const).map((u) => (
                <button key={u} role="radio" aria-checked={unidad === u} onClick={() => setUnidad(u)}
                  className={cn('h-6 rounded px-2 capitalize', unidad === u ? 'bg-background shadow-sm' : 'text-muted-foreground')}>{u}</button>
              ))}
            </div>
          </div>
          <ChartContainer config={confInd} className="aspect-auto h-52 w-full">
            <BarChart data={datos} margin={{ left: -16, right: 4, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="nivel" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} />
              <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11 }} width={44} />
              <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
              <ChartLegend content={<ChartLegendContent />} />
              <Bar dataKey="hoy" fill="var(--color-hoy)" radius={4} />
              <Bar dataKey="despues" fill="var(--color-despues)" radius={4} />
            </BarChart>
          </ChartContainer>
        </div>
        {ind.capa_oficial && !publico && (
          <>
            <Separator />
            <div>
              <p className="mb-2 text-xs font-medium text-muted-foreground">Categoría oficial (Decreto 1807), {unidad}</p>
              <BarraCategorias por={ind.capa_oficial.por_categoria} unidad={unidad} />
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">La norma no ordena dentro del riesgo alto; el puntaje sí.</p>
              {ind.capa_oficial.fuentes?.length ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {ind.capa_oficial.fuentes.map((f) => <Badge key={f.id} variant="secondary" className="max-w-full truncate font-normal" title={f.aplica}>{f.nombre}</Badge>)}
                </div>
              ) : null}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------- lluvia ---------- */
// Texto de la alerta (agregado por zona, sin datos personales) para leerla en voz alta.
const textoAlerta = (alerta: LluviaZona[]) =>
  `Alerta por lluvia. ${alerta.length === 1 ? 'Una zona supera' : `${alerta.length} zonas superan`} su umbral: ${alerta.map((d) => d.nombre_zona).join(', ')}. ` +
  (alerta.find((d) => d.accion)?.accion ?? 'Siga las indicaciones de los organismos de socorro.');

function TarjetaLluvia({ datos, ctx }: { datos: LluviaZona[]; ctx: ContextoTarjeta }) {
  const [notif, setNotif] = useState<Record<string, ResultadoNotificacion | 'enviando'>>({});
  const [planes, setPlanes] = useState<Map<string, ZonaPlan> | null>(null);
  const alerta = (datos ?? []).filter((d) => d.en_alerta);
  const simular = async (id: string) => {
    setNotif((s) => ({ ...s, [id]: 'enviando' }));
    const r = await api.simularNotificacion(id);
    setNotif((s) => ({ ...s, [id]: r }));
  };
  useEffect(() => { let vivo = true; api.plan(ctx.rol).then((p) => vivo && setPlanes(new Map(p.map((z) => [z.id_zona, z])))); return () => { vivo = false; }; }, [ctx.rol]);
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="text-base">Lluvia de {n(Math.max(0, ...(datos ?? []).map((d) => d.mm ?? 0)))} mm/h</CardTitle>
        <CardDescription>{alerta.length ? `${alerta.length} de ${datos.length} zonas superan su umbral.` : 'Ninguna zona supera su umbral.'}</CardDescription>
        <CardAction>{alerta.length > 0 && <Badge className="bg-red-700 text-white"><BellRing /> {alerta.length} en alerta</Badge>}</CardAction>
      </CardHeader>
      <CardContent className="px-2">
        <ul className="space-y-1">
          {(datos ?? []).map((d, i) => {
            const r = notif[d.id_zona];
            const k = d.umbral && d.mm != null ? Math.min(1.5, d.mm / d.umbral) : 0;
            const at = d.accion ? { accion: d.accion, fuente: planes?.get(d.id_zona)?.alerta_temprana?.fuente ?? 'Decreto 1807 de 2014, art. 20' } : planes?.get(d.id_zona)?.alerta_temprana;
            return (
              <motion.li key={d.id_zona} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.035 * i, duration: 0.2 }}
                className={cn('rounded-lg px-2 py-2', d.en_alerta && 'bg-red-50/70')}>
                <div className="flex items-center gap-2 text-sm">
                  {d.en_alerta ? <BellRing className="size-3.5 shrink-0 text-red-700" /> : <CloudRain className="size-3.5 shrink-0 text-muted-foreground" />}
                  <button className="min-w-0 truncate text-left font-medium hover:underline" onClick={() => ctx.alAccion({ tipo: 'zona', id_zona: d.id_zona })}>{d.nombre_zona}</button>
                  <span className="ml-auto shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                    umbral {d.umbral ?? '—'} mm · <span className={cn(d.en_alerta && 'font-medium text-red-800')}>{d.pct_umbral ?? '—'}&nbsp;%</span>
                  </span>
                </div>
                <div className="relative mt-1.5 ml-5.5 h-1.5 rounded-full bg-muted" aria-hidden>
                  <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(k / 1.5) * 100}%`, background: d.en_alerta ? '#b91c1c' : '#0ea5e9' }} />
                  <div className="absolute -top-0.5 -bottom-0.5 w-px bg-foreground/50" style={{ left: `${(1 / 1.5) * 100}%` }} />
                </div>
                {d.en_alerta && at && <p className="mt-1.5 ml-5.5 text-xs leading-snug text-muted-foreground">{at.accion} <span className="opacity-70">({at.fuente})</span></p>}
                {d.en_alerta && ctx.rol === 'funcionario' && (
                  <div className="mt-2 ml-5.5">
                    {!r ? (
                      <Button size="sm" variant="outline" onClick={() => simular(d.id_zona)}><Send /> Simular notificación</Button>
                    ) : r === 'enviando' ? (
                      <span className="animate-pulso text-xs text-muted-foreground">Preparando mensajes…</span>
                    ) : (
                      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-1.5 text-xs">
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          <span><span className="text-base font-semibold tabular-nums text-acento">{n(r.enviados)}</span> enviados (simulado)</span>
                          <span className="inline-flex items-center gap-1"><ShieldOff className="size-3.5 text-muted-foreground" /><span className="font-semibold tabular-nums">{n(r.omitidos_sin_consentimiento)}</span> sin consentimiento</span>
                        </div>
                        <CanalesNotificacion r={r} className="text-muted-foreground" />
                        {r.mensaje_individual && <blockquote className="border-l-2 border-acento/60 pl-2 text-muted-foreground">{r.mensaje_individual}</blockquote>}
                        {r.mensaje_individual && <BotonEscuchar rol={ctx.rol} texto={r.mensaje_individual} uso="notificacion" className="-ml-2" />}
                        <p className="text-muted-foreground">{r.nota ?? 'Simulación: no se envió ningún mensaje. Solo se notifica a hogares que aceptaron (Ley 1581 de 2012).'}</p>
                      </motion.div>
                    )}
                  </div>
                )}
              </motion.li>
            );
          })}
        </ul>
        {alerta.length > 0 && (
          <div className="mt-2 px-1">
            {/* Lectura de la alerta (CAP) con TTS local: es el audio que ZommIA usaría en las llamadas (simulado). */}
            <BotonEscuchar rol={ctx.rol} uso="alerta" texto={textoAlerta(alerta)} />
          </div>
        )}
        {ctx.rol === 'publico' && <p className="mt-2 px-2 text-xs text-muted-foreground">Las notificaciones a hogares solo las gestiona un funcionario.</p>}
        {ctx.rol === 'funcionario' && (
          <div className="mt-3 px-2">
            {/* CAP 1.2 (OASIS): la misma alerta, agregada por zona y sin datos personales. */}
            <Button asChild variant="outline" size="sm" className="h-9">
              <a href={`/api/alertas/lluvia/cap${datos?.[0]?.fecha_hora ? `?fecha_hora=${encodeURIComponent(datos[0].fecha_hora)}` : ''}`} download="alerta-cap.xml">
                <Download /> Descargar alerta CAP
              </a>
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------- propagación ---------- */
// Algunos campos llegan como `unknown` en el contrato: se muestran si son número, objeto de conteos o lista de textos.
const total = (v: unknown): number | null => {
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    for (const k of ['total', 'viviendas', 'personas', 'n']) if (typeof o[k] === 'number') return o[k] as number;
    const nums = Object.values(o).filter((x): x is number => typeof x === 'number');
    return nums.length ? nums.reduce((a, b) => a + b, 0) : null;
  }
  return null;
};
const textos = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : String((x as { texto?: string; descripcion?: string })?.texto ?? (x as { descripcion?: string })?.descripcion ?? JSON.stringify(x)))) : typeof v === 'string' ? [v] : []);
const ETIQ: Record<string, string> = { menores_5: 'menores de 5', adultos_mayores: 'adultos mayores', discapacidad: 'con discapacidad', personas_discapacidad: 'con discapacidad' };

function TarjetaPropagacion({ p, ctx }: { p: Propagacion; ctx: ContextoTarjeta }) {
  const h = (p.historico && typeof p.historico === 'object' ? p.historico : null) as Record<string, number> | null;
  const c = p.corta_la_cadena;
  const vul = p.vulnerables_expuestos;
  const supuestos = textos(p.supuestos);
  const kpis: [string, number | null][] = [
    ['Viviendas expuestas', p.viviendas_expuestas], ['Personas expuestas', p.personas_expuestas],
    ['Vulnerables', total(vul)], ['Fuera de la zona', total(p.fuera_de_la_zona)],
  ];
  const saltos = p.expuestas_por_salto ?? [];
  const maxS = Math.max(1, ...saltos.map((x) => x.viviendas));
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><Waves className="size-3.5" /> Propagación{p.distancia_max_m ? ` · hasta ${n(Math.round(p.distancia_max_m))} m` : ''}</CardDescription>
        <CardTitle className="text-base">{p.nombre_zona ?? p.id_zona}</CardTitle>
        {p.estimacion_local && <CardAction><Badge variant="outline" className="whitespace-nowrap font-normal">Estimación local</Badge></CardAction>}
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {kpis.map(([k, v], i) => (
            <motion.div key={k} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 * i }}>
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="text-xl font-semibold tabular-nums" style={i === 0 ? { color: NIVEL.critico.tinta } : undefined}>{n(v)}</dd>
            </motion.div>
          ))}
        </dl>
        {vul != null && typeof vul === 'object' ? (
          <p className="text-xs text-muted-foreground">
            {Object.entries(vul as Record<string, unknown>).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${n(v as number)} ${ETIQ[k] ?? k.replace(/_/g, ' ')}`).join(' · ')}
          </p>
        ) : null}
        {saltos.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Inmuebles que alcanza en cada salto (incluye locales sin hogares)</p>
            <ul className="space-y-1">
              {saltos.map((x, i) => (
                <motion.li key={x.salto} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.5 + i * 0.35 }}
                  className="grid grid-cols-[3.5rem_1fr_2.5rem] items-center gap-2 text-xs">
                  <span className="text-muted-foreground">Salto {x.salto}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-red-600" style={{ width: `${(x.viviendas / maxS) * 100}%` }} /></span>
                  <span className="text-right tabular-nums">{n(x.viviendas)}</span>
                </motion.li>
              ))}
            </ul>
          </div>
        )}
        {p.expuestas_por_nivel && (
          <div className="flex flex-wrap gap-1.5">
            {NIVELES.filter((k) => (p.expuestas_por_nivel?.[k] ?? 0) > 0).map((k) => (
              <EtiquetaNivel key={k} nivel={k} tam="sm" nombre={nombreNivel(k, ctx.rol)} sufijo={n(p.expuestas_por_nivel?.[k])} />
            ))}
          </div>
        )}
        {h && typeof h.eventos !== 'number' && typeof (h as unknown as { lectura?: unknown }).lectura === 'string' && (
          <p className="text-xs text-muted-foreground">Histórico: {(h as unknown as { lectura: string }).lectura}</p>
        )}
        {h && typeof h.eventos === 'number' && (h.eventos === 0 ? (
          <p className="text-xs text-muted-foreground">Histórico: sin eventos de este tipo en la zona para calibrar.</p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Histórico: <span className="tabular-nums text-foreground">{n(h.eventos)}</span> eventos; en promedio <span className="tabular-nums text-foreground">{n(h.prom_viviendas_afectadas)}</span> viviendas afectadas, máximo <span className="tabular-nums text-foreground">{n(h.max_viviendas_afectadas)}</span>.
          </p>
        ))}
        {c && (
          <div className="rounded-lg border border-acento/40 bg-acento/[.06] p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-acento"><Scissors className="size-3.5" /> Qué corta la cadena</p>
            <p className="mt-1 text-sm font-semibold">{MEDIDA[c.medida as keyof typeof MEDIDA]?.nombre ?? c.medida}</p>
            <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{c.descripcion}</p>
            <p className="mt-1.5 text-xs text-muted-foreground">Fuente: {c.fuente}</p>
          </div>
        )}
        {supuestos.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
              Supuestos <Badge variant="secondary" className="ml-1 h-4 px-1.5 text-[0.625rem] font-normal">supuesto nuestro</Badge>
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-muted-foreground">
              {supuestos.map((x) => <li key={x}>{x}</li>)}
            </ul>
          </details>
        )}
      </CardContent>
      {p.id_zona && (
        <CardFooter className="gap-2 border-t pt-3">
          <Button variant="outline" size="sm" onClick={() => ctx.alPreguntar(`Plan para ${p.id_zona}`)}>Ver el plan de la zona</Button>
        </CardFooter>
      )}
    </Card>
  );
}
