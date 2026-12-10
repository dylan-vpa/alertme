// Tarjetas de las herramientas del agente: el PDF del plan (/pdf), una dirección (/direccion) y un barrio (/barrio).
// Solo muestran datos públicos o agregados: el punto consultado, la geografía real (POT, arroyos, plan comunitario)
// y las cifras por barrio de la muestra. Nunca datos de una vivienda.
import { useState } from 'react';
import { ClipboardCheck, FileText, Footprints, Home, MapPin, Phone, Route, ShieldAlert, TrendingDown, Wallet, Waves } from 'lucide-react';
import type { BarrioChat, ConteoEscenario, DireccionChat, Documento, PlanVisitas, Presupuesto, ProyeccionPlan } from '@/lib/chat';
import { AMENAZA, NIVEL, NIVELES, cop, n, pt } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { BotonDescarga } from '../ui/boton-descarga';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../ui/card';
import { BadgeMedida, type ContextoTarjeta } from './Tarjetas';

const metros = (m: number) => (m <= 0 ? 'lo cruza' : m < 1000 ? `a ${Math.round(m)} m` : `a ${(m / 1000).toFixed(1)} km`);

/* ---------- PDF del plan ---------- */
export function TarjetaDocumento({ doc, ctx }: { doc: Documento; ctx: ContextoTarjeta }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><FileText className="size-3.5" aria-hidden /> Documento en PDF</CardDescription>
        <CardTitle className="text-base">{doc.titulo}</CardTitle>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">
        La descarga empezó sola. Si no la ve, vuelva a pedirla con el botón.
      </CardContent>
      <CardFooter className="border-t pt-3">
        <BotonDescarga ruta={doc.ruta} rol={ctx.rol} nombre={doc.nombre}>Descargar PDF</BotonDescarga>
      </CardFooter>
    </Card>
  );
}

/* ---------- dirección ---------- */
const TONO: Record<string, string> = {
  dentro_alta: 'border-red-200 bg-red-50 text-red-900',
  dentro_media: 'border-orange-200 bg-orange-50 text-orange-900',
  cerca: 'border-yellow-300 bg-yellow-50 text-yellow-900',
  fuera: 'border-emerald-200 bg-emerald-50 text-emerald-900',
};

export function TarjetaDireccion({ r, ctx }: { r: DireccionChat; ctx: ContextoTarjeta }) {
  if (r.estado !== 'ubicada' || !r.punto) {
    const opciones = [...(r.candidatos ?? []).map((c) => c.nombre), ...(r.lugares ?? []).map((l) => l.etiqueta)].slice(0, 5);
    return (
      <Card size="sm">
        <CardHeader>
          <CardDescription className="flex items-center gap-1.5"><MapPin className="size-3.5" aria-hidden /> Dirección</CardDescription>
          <CardTitle className="text-base">{r.direccion ?? 'No la pudimos ubicar'}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>{r.mensaje}</p>
          {opciones.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {opciones.map((o) => (
                <Button key={o} variant="outline" size="sm" onClick={() => ctx.alPreguntar(`/direccion ${r.direccion ? `${r.direccion}, ${o}` : o}`)}>{o}</Button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    );
  }
  const e = r.entorno;
  const equipo = ctx.rol !== 'publico';
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><MapPin className="size-3.5" aria-hidden /> {r.punto.etiqueta}</CardDescription>
        <CardTitle className="text-base">{r.titulo}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className={cn('rounded-xl border p-3', TONO[r.exposicion ?? 'fuera'])}>
          <p className="font-semibold capitalize">{r.nivel_texto}</p>
          <p className="mt-0.5">{r.explicacion}</p>
          {r.en_alerta && <p className="mt-1 font-semibold">Hay alerta por lluvia en esta zona.</p>}
        </div>
        {r.zona && (
          <p className="flex items-center gap-2">
            <Badge variant="outline">{r.zona.id_zona}</Badge>
            <span>{r.zona.nombre_zona} · {AMENAZA[r.zona.tipo_amenaza as keyof typeof AMENAZA] ?? r.zona.tipo_amenaza} · {metros(r.zona.distancia_m)}</span>
          </p>
        )}
        {e && (
          <ul className="space-y-1.5">
            {e.barrio && <li className="flex gap-2"><Home className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> Barrio {e.barrio.nombre}{e.barrio.localidad ? ` (${e.barrio.localidad})` : ''}{e.sector ? ` · sector ${e.sector}` : ''}</li>}
            {e.arroyos.map((a) => (
              <li key={a.nombre} className="flex gap-2"><Waves className="mt-0.5 size-4 shrink-0 text-sky-600" aria-hidden /> {a.nombre} ({a.estado}) {metros(a.distancia_m)}</li>
            ))}
            {e.plan_comunitario?.punto_encuentro && (
              <li className="flex gap-2"><Route className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden /> Punto de encuentro del plan comunitario: {e.plan_comunitario.punto_encuentro}</li>
            )}
          </ul>
        )}
        {e?.fuente && <p className="text-xs text-muted-foreground">{e.fuente}</p>}
      </CardContent>
      <CardFooter className="flex-wrap gap-2 border-t pt-3">
        {r.zona && <Button variant="outline" size="sm" onClick={() => ctx.alAccion({ tipo: 'zona', id_zona: r.zona!.id_zona })}><MapPin /> Ver la zona</Button>}
        {equipo && r.direccion && ctx.alAbrirPanel && (
          <Button variant="outline" size="sm" onClick={() => ctx.alAbrirPanel!('predio', { direccion: r.direccion! })}><Home /> Abrir predio por dirección</Button>
        )}
        {!equipo && r.linea_emergencias && <Button asChild size="sm"><a href={`tel:${r.linea_emergencias}`}><Phone /> Emergencias {r.linea_emergencias}</a></Button>}
      </CardFooter>
    </Card>
  );
}

/* ---------- barrio ---------- */
export function TarjetaBarrio({ b, ctx }: { b: BarrioChat; ctx: ContextoTarjeta }) {
  const p = b.pot;
  const pn = b.muestra?.por_nivel ?? {};
  const altos = (pn.critico ?? 0) + (pn.alto ?? 0);
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><MapPin className="size-3.5" aria-hidden /> Barrio{b.localidad ? ` · localidad ${b.localidad}` : ''}</CardDescription>
        <CardTitle className="text-lg">{b.nombre}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {p && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg border p-2"><p className="text-lg font-semibold tabular-nums">{n(p.area_ha)}</p><p className="text-xs text-muted-foreground">hectáreas</p></div>
            <div className="rounded-lg border p-2"><p className="text-lg font-semibold tabular-nums">{n(p.arroyos.length)}</p><p className="text-xs text-muted-foreground">arroyos cerca</p></div>
            <div className="rounded-lg border p-2"><p className="text-lg font-semibold tabular-nums">{n(p.sectores)}</p><p className="text-xs text-muted-foreground">sectores</p></div>
          </div>
        )}
        {b.muestra && (
          <p>En la muestra: <span className="font-semibold tabular-nums">{n(b.muestra.viviendas)}</span> viviendas y <span className="tabular-nums">{n(b.muestra.personas)}</span> personas; <span className="font-semibold tabular-nums">{n(altos)}</span> en nivel crítico o alto.</p>
        )}
        {p && (
          <ul className="space-y-1.5">
            {p.arroyos.map((a) => <li key={a.nombre} className="flex gap-2"><Waves className="mt-0.5 size-4 shrink-0 text-sky-600" aria-hidden /> {a.nombre} ({a.estado}) {metros(a.distancia_m)}</li>)}
            {p.proteccion && <li className="flex gap-2"><ShieldAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden /> {p.proteccion.tipos.join(', ')} {metros(p.proteccion.distancia_m)}</li>}
            {p.cienagas.map((c) => <li key={c.nombre} className="flex gap-2"><Waves className="mt-0.5 size-4 shrink-0 text-teal-600" aria-hidden /> {c.nombre} {metros(c.distancia_m)}</li>)}
            {p.plan_comunitario && (
              <li className="flex gap-2"><Route className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                <span>Plan comunitario de gestión del riesgo{p.plan_comunitario.fecha ? ` (${p.plan_comunitario.fecha})` : ''}. Punto de encuentro: {p.plan_comunitario.puntos_de_encuentro.split(';')[0]}</span>
              </li>
            )}
            {p.vecinos.length > 0 && <li className="text-xs text-muted-foreground">Limita con {p.vecinos.join(', ')}.</li>}
          </ul>
        )}
        {b.zonas.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">Zonas de amenaza que lo tocan</p>
            {b.zonas.map((z) => (
              <button key={z.id_zona} type="button" onClick={() => ctx.alAccion({ tipo: 'zona', id_zona: z.id_zona })}
                className="flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left hover:bg-muted">
                <Badge variant="outline">{z.id_zona}</Badge>
                <span className="min-w-0 flex-1 truncate">{z.nombre_zona}</span>
                <BadgeMedida medida={z.medida_principal} />
              </button>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">{b.fuente}</p>
      </CardContent>
      {ctx.rol !== 'publico' && b.zonas[0] && (
        <CardFooter className="flex-wrap gap-2 border-t pt-3">
          <Button variant="outline" size="sm" onClick={() => ctx.alPreguntar(`/pdf ${b.zonas[0].id_zona}`)}><FileText /> PDF del plan de {b.zonas[0].id_zona}</Button>
          {ctx.alAbrirPanel && <Button variant="ghost" size="sm" onClick={() => ctx.alAbrirPanel!('plan', { zona: b.zonas[0].id_zona })}>Abrir el plan</Button>}
        </CardFooter>
      )}
    </Card>
  );
}

/* ---------- antes y después (barras apiladas por nivel) ---------- */
export function BarraNiveles({ c, total, etiqueta }: { c: ConteoEscenario; total: number; etiqueta: string }) {
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs text-muted-foreground"><span>{etiqueta}</span><span className="tabular-nums">{n(c.criticos)} críticos</span></div>
      <div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${etiqueta}: ${NIVELES.map((k) => `${c.por_nivel[k].inmuebles} ${NIVEL[k].nombre}`).join(', ')}`}>
        {NIVELES.map((k) => <div key={k} style={{ width: `${(c.por_nivel[k].inmuebles / (total || 1)) * 100}%`, background: NIVEL[k].color }} />)}
      </div>
    </div>
  );
}
export const Cifra = ({ valor, texto, tono }: { valor: string; texto: string; tono?: string }) => (
  <div className="rounded-lg border p-2 text-center"><p className={cn('text-lg font-semibold tabular-nums', tono)}>{valor}</p><p className="text-xs leading-tight text-muted-foreground">{texto}</p></div>
);
export const totalDe = (c: ConteoEscenario) => NIVELES.reduce((a, k) => a + c.por_nivel[k].inmuebles, 0);

/* ---------- presupuesto ---------- */
export function TarjetaPresupuesto({ p, ctx }: { p: Presupuesto; ctx: ContextoTarjeta }) {
  const total = totalDe(p.antes);
  const crit: Record<string, string> = { orden: 'Orden del plan', eficiencia: 'Eficiencia', vulnerables: 'Vulnerables primero' };
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><Wallet className="size-3.5" aria-hidden /> Presupuesto · {crit[p.criterio]}</CardDescription>
        <CardTitle className="text-lg">{cop(p.monto_cop)} cubren el {p.cubre_pct} % del plan</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="grid grid-cols-3 gap-2">
          <Cifra valor={`${n(p.antes.criticos)} → ${n(p.con_presupuesto.criticos)}`} texto="inmuebles críticos" tono="text-critico" />
          <Cifra valor={n(p.vulnerables_que_salen_de_critico)} texto="vulnerables salen de crítico" />
          <Cifra valor={`${p.logro_de_la_meta_pct} %`} texto="de la meta del plan" />
        </div>
        <div className="space-y-2">
          <BarraNiveles c={p.antes} total={total} etiqueta="Hoy" />
          <BarraNiveles c={p.con_presupuesto} total={total} etiqueta={`Con ${cop(p.monto_cop)}`} />
          <BarraNiveles c={p.plan_completo} total={total} etiqueta={`Plan completo (${cop(p.costo_plan_completo_cop)})`} />
        </div>
        <div className="space-y-1">
          {p.zonas.filter((z) => z.asignado_cop > 0).slice(0, 8).map((z) => (
            <button key={z.id_zona} type="button" onClick={() => ctx.alAccion({ tipo: 'zona', id_zona: z.id_zona })}
              className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-muted">
              <Badge variant="outline">{z.id_zona}</Badge>
              <span className="min-w-0 flex-1 truncate text-xs">{z.nombre_zona}</span>
              <span className="w-24 shrink-0"><span className="block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full bg-acento" style={{ width: `${Math.min(100, z.cobertura_pct)}%` }} /></span></span>
              <span className="w-10 text-right text-xs tabular-nums">{z.cobertura_pct} %</span>
            </button>
          ))}
        </div>
        {p.comparacion && (
          <div className="rounded-lg border">
            <p className="border-b px-2 py-1.5 text-xs font-medium text-muted-foreground">Mismo monto, otro criterio</p>
            {p.comparacion.map((c) => (
              <button key={c.criterio} type="button" disabled={c.criterio === p.criterio} onClick={() => ctx.alPreguntar(`/presupuesto ${Math.round(p.monto_cop / 1e6)} millones ${c.criterio}`)}
                className={cn('flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-muted disabled:font-semibold disabled:hover:bg-transparent')}>
                <span className="flex-1">{crit[c.criterio] ?? c.criterio}</span>
                <span className="tabular-nums">{n(c.criticos_que_bajan)} críticos</span>
                <span className="w-28 text-right tabular-nums">{n(c.vulnerables_que_salen_de_critico)} vulnerables</span>
              </button>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">{p.supuestos[0]}</p>
      </CardContent>
      <CardFooter className="flex-wrap gap-2 border-t pt-3">
        <Button variant="outline" size="sm" onClick={() => ctx.alPreguntar(`/proyeccion ${Math.round(p.monto_cop / 1e6)} millones`)}><TrendingDown /> Ver la proyección</Button>
        <BotonDescarga ruta="/api/documentos/plan" rol={ctx.rol} nombre="plan-de-prevencion-territorial">PDF del plan</BotonDescarga>
      </CardFooter>
    </Card>
  );
}

/* ---------- proyección: qué pasa si se aplica el plan ---------- */
export function TarjetaProyeccion({ p, ctx }: { p: ProyeccionPlan; ctx: ContextoTarjeta }) {
  const total = totalDe(p.antes);
  const titulo = p.alcance.territorio ? `Las ${p.alcance.zonas} zonas` : `${p.alcance.nombre_zona} (${p.alcance.id_zona})`;
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><TrendingDown className="size-3.5" aria-hidden /> Si se aplica {p.con_presupuesto ? `lo que alcanza con ${cop(p.con_presupuesto.monto_cop)}` : 'el plan'}</CardDescription>
        <CardTitle className="text-lg">{titulo}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="grid grid-cols-3 gap-2">
          <Cifra valor={`${n(p.antes.criticos)} → ${n(p.despues.criticos)}`} texto="inmuebles críticos" tono="text-critico" />
          <Cifra valor={`${n(p.antes.personas_criticas)} → ${n(p.despues.personas_criticas)}`} texto="personas en riesgo crítico" />
          <Cifra valor={`${n(p.antes.vulnerables_criticos_total)} → ${n(p.despues.vulnerables_criticos_total)}`} texto="niños, mayores y con discapacidad" />
        </div>
        <div className="space-y-2">
          <BarraNiveles c={p.antes} total={total} etiqueta="Hoy" />
          <BarraNiveles c={p.despues} total={total} etiqueta="Después" />
        </div>
        <ul className="space-y-1.5">
          {p.como_baja_el_riesgo.filter((m) => m.inmuebles).map((m) => (
            <li key={m.medida} className="flex items-start gap-2">
              <BadgeMedida medida={m.medida} />
              <span className="text-xs"><span className="font-medium">{n(m.inmuebles)} inmuebles · {m.componente}.</span> {m.texto}</span>
            </li>
          ))}
        </ul>
        <p className="rounded-lg bg-muted/60 p-2 text-xs">
          Por año: {pt(p.por_anio.emergencias_esperadas)} emergencias esperadas{p.por_anio.probabilidad_pct != null ? ` (${p.por_anio.probabilidad_pct} % de probabilidad)` : ''}; personas afectadas {pt(p.por_anio.personas_afectadas_hoy)} hoy → unas {pt(p.por_anio.personas_afectadas_con_plan)} con el plan. {p.por_anio.nota}
        </p>
      </CardContent>
      <CardFooter className="flex-wrap gap-2 border-t pt-3">
        <span className="mr-auto text-xs text-muted-foreground">Costo: {cop(p.costo_cop)}</span>
        {ctx.rol !== 'publico' && p.alcance.id_zona && <BotonDescarga ruta={`/api/documentos/plan/${p.alcance.id_zona}`} rol={ctx.rol} nombre={`plan-${p.alcance.id_zona}`}>PDF de la zona</BotonDescarga>}
      </CardFooter>
    </Card>
  );
}

/* ---------- plan de visitas de Campo ---------- */
export function TarjetaPlanVisitas({ p, ctx }: { p: PlanVisitas; ctx: ContextoTarjeta }) {
  const [abierto, setAbierto] = useState(1);
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><Footprints className="size-3.5" aria-hidden /> Plan de visitas{p.zona ? ` · ${p.zona}` : ''} · {p.por_dia} por día</CardDescription>
        <CardTitle className="text-lg">{n(p.programadas)} visitas en {p.jornadas.length} {p.jornadas.length === 1 ? 'jornada' : 'jornadas'}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p className="text-xs text-muted-foreground">{n(p.criticas_programadas)} de riesgo crítico · {n(p.vulnerables_cubiertos)} personas vulnerables · todas las pendientes ({n(p.pendientes_total)}) toman {n(p.dias_para_todas)} días a este ritmo.</p>
        {p.jornadas.map((j) => (
          <div key={j.dia} className="rounded-lg border">
            <button type="button" onClick={() => setAbierto(abierto === j.dia ? 0 : j.dia)} aria-expanded={abierto === j.dia}
              className="flex w-full items-center gap-2 px-2.5 py-2 text-left">
              <span className="font-semibold">Día {j.dia}</span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{j.barrios.join(', ')}</span>
              <span className={cn('text-xs tabular-nums', !j.cabe_en_jornada && 'font-semibold text-critico')}>{pt(j.km)} km · {pt(j.horas)} h</span>
            </button>
            {abierto === j.dia && (
              <ol className="space-y-1 border-t px-2.5 py-2">
                {j.visitas.map((v) => (
                  <li key={v.id_inmueble}>
                    <button type="button" className="flex w-full items-start gap-2 rounded-md p-1 text-left hover:bg-muted"
                      onClick={() => ctx.alAccion({ tipo: 'inmueble', id: v.id_inmueble, lat: v.lat, lon: v.lon, id_zona: v.id_zona })}>
                      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground text-[11px] font-semibold text-background">{v.orden}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5"><span className="font-medium">{v.id_inmueble}</span><span className="size-2 rounded-full" style={{ background: NIVEL[v.nivel as keyof typeof NIVEL]?.color }} aria-label={`nivel ${v.nivel}`} /><span className="truncate text-xs text-muted-foreground">{v.barrio}</span></span>
                        <span className="block text-xs text-muted-foreground">{v.motivos.join(' · ')}{v.vulnerables ? ` · ${v.vulnerables} vulnerables` : ''}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
        <p className="text-xs text-muted-foreground">{p.supuestos.minutos_por_visita} min por visita y a pie a {p.supuestos.km_por_hora} km/h. Escriba «/ruta {p.zona ?? 'ZD-01'} 10» para 10 visitas por día.</p>
      </CardContent>
      <CardFooter className="flex-wrap gap-2 border-t pt-3">
        {[6, 8, 10, 12].filter((k) => k !== p.por_dia).map((k) => (
          <Button key={k} variant="outline" size="sm" onClick={() => ctx.alPreguntar(`/ruta ${p.zona ?? ''} ${k}`.replace(/\s+/g, ' '))}>{k} por día</Button>
        ))}
        {p.jornadas[0] && <Button size="sm" onClick={() => ctx.alPreguntar(`¿Qué reviso en ${p.jornadas[0].visitas[0].id_inmueble}?`)}><ClipboardCheck /> Empezar: qué reviso</Button>}
      </CardFooter>
    </Card>
  );
}
