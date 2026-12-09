// Tarjetas del chat para los roles campo y ciudadanía, más la ficha y la calidad de datos.
import { useState } from 'react';
import { FotosVisita } from '../fotos/FotosVisita';
import { motion } from 'motion/react';
import {
  AlertTriangle, BellRing, CheckCircle2, ClipboardCheck, ClipboardPen, Database, FileHeart, HardHat, MapPin, Phone, ShieldCheck, Users,
} from 'lucide-react';
import type { Checklist, MiBarrio } from '@/lib/chat';
import { erroresYObservaciones, type Calidad, type InmuebleCampo, type InmuebleRiesgo, type NuevaVisita, type VisitaPendiente } from '@/lib/types';
import { api } from '@/lib/api';
import { AMENAZA, MEDIDA, cop, n } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '../ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '../ui/sheet';
import { Textarea } from '../ui/textarea';
import { EtiquetaNivel } from '../ui/nivel';
import type { ContextoTarjeta } from './Tarjetas';

const TEXTO_REVISION = 'Pendiente de revisión por el equipo de prevención';
const MATERIALES = ['Bloque/concreto', 'Mixto', 'Bahareque', 'Madera', 'Materiales recuperados'];
const ESTADOS = ['Bueno', 'Regular', 'Malo'] as const;

/* ---------- formulario de visita (Sheet) ---------- */
type Borrador = { estado_estructural: NuevaVisita['estado_estructural'] | ''; material: string; tiene_muro: boolean | null; requiere_reubicacion: boolean | null; observaciones: string };

function Opciones<T extends string | boolean>({ etiqueta, valor, opciones, alCambiar }: { etiqueta: string; valor: T | null | ''; opciones: { v: T; t: string }[]; alCambiar: (v: T) => void }) {
  const id = `op-${etiqueta.replace(/\W+/g, '-')}`;
  return (
    <fieldset>
      <legend id={id} className="mb-1.5 text-sm font-medium">{etiqueta}</legend>
      <div role="radiogroup" aria-labelledby={id} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${opciones.length}, minmax(0, 1fr))` }}>
        {opciones.map((o) => (
          <button key={String(o.v)} type="button" role="radio" aria-checked={valor === o.v} onClick={() => alCambiar(o.v)}
            className={cn('h-12 rounded-lg border text-base font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
              valor === o.v ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted')}>
            {o.t}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function FormularioVisita({ x, abierto, alCerrar, alGuardar, rol }: {
  x: InmuebleCampo; abierto: boolean; alCerrar: () => void; alGuardar: (id_visita: string) => void; rol: ContextoTarjeta['rol'];
}) {
  const movil = useIsMobile();
  const [b, setB] = useState<Borrador>({ estado_estructural: '', material: x.material_predominante && MATERIALES.includes(x.material_predominante) ? x.material_predominante : '', tiene_muro: null, requiere_reubicacion: null, observaciones: '' });
  const [paso, setPaso] = useState<'datos' | 'confirmar' | 'enviando' | 'listo'>('datos');
  const [error, setError] = useState<string | null>(null);
  const [guardada, setGuardada] = useState<string | null>(null);
  const [fotoId, setFotoId] = useState<string | undefined>();
  const completo = b.estado_estructural && b.material && b.tiene_muro !== null && b.requiere_reubicacion !== null;
  const siNo = (v: boolean | null) => (v === null ? '—' : v ? 'Sí' : 'No');

  const guardar = async () => {
    setPaso('enviando'); setError(null);
    try {
      const v = await api.registrarVisita(rol, {
        id_inmueble: x.id_inmueble, estado_estructural: b.estado_estructural as NuevaVisita['estado_estructural'], material: b.material,
        tiene_muro: b.tiene_muro!, requiere_reubicacion: b.requiere_reubicacion!, observaciones: b.observaciones,
        ...(fotoId && { fotoId }),
      });
      setGuardada(v.id_visita); setPaso('listo'); alGuardar(v.id_visita);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar la visita.'); setPaso('confirmar');
    }
  };

  return (
    <Sheet open={abierto} onOpenChange={(o) => !o && alCerrar()}>
      <SheetContent side={movil ? 'bottom' : 'right'} className={cn('gap-0 overflow-y-auto', movil ? 'max-h-[92dvh] rounded-t-2xl' : 'w-full sm:max-w-md')}>
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="flex items-center gap-2 text-lg"><ClipboardPen className="size-5" aria-hidden /> Registrar visita</SheetTitle>
          <SheetDescription>{x.id_inmueble} · {x.barrio} · zona {x.id_zona}</SheetDescription>
        </SheetHeader>

        {paso === 'listo' ? (
          <div className="flex flex-col items-center gap-3 p-6 text-center" role="status">
            <CheckCircle2 className="size-12 text-acento" aria-hidden />
            <p className="text-lg font-semibold">Visita registrada</p>
            <p className="text-sm text-muted-foreground">{guardada} · {TEXTO_REVISION}. El puntaje no cambia hasta esa revisión.</p>
            <Button className="mt-2 h-12 w-full text-base" onClick={alCerrar}>Listo</Button>
          </div>
        ) : paso === 'datos' ? (
          <form className="flex flex-col gap-5 p-4" onSubmit={(e) => { e.preventDefault(); if (completo) setPaso('confirmar'); }}>
            <Opciones etiqueta="Estado estructural" valor={b.estado_estructural} opciones={ESTADOS.map((v) => ({ v, t: v }))} alCambiar={(v) => setB({ ...b, estado_estructural: v })} />
            <div>
              <label htmlFor="material-visita" className="mb-1.5 block text-sm font-medium">Material predominante</label>
              <Select value={b.material} onValueChange={(v) => setB({ ...b, material: v })}>
                <SelectTrigger id="material-visita" className="h-12 w-full text-base data-[size=default]:h-12"><SelectValue placeholder="Elija el material" /></SelectTrigger>
                <SelectContent>{MATERIALES.map((m) => <SelectItem key={m} value={m} className="min-h-11 text-base">{m}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Opciones etiqueta="¿Tiene muro de contención?" valor={b.tiene_muro} opciones={[{ v: true, t: 'Sí' }, { v: false, t: 'No' }]} alCambiar={(v) => setB({ ...b, tiene_muro: v })} />
            <Opciones etiqueta="¿Requiere reubicación?" valor={b.requiere_reubicacion} opciones={[{ v: true, t: 'Sí' }, { v: false, t: 'No' }]} alCambiar={(v) => setB({ ...b, requiere_reubicacion: v })} />
            <div>
              <label htmlFor="obs-visita" className="mb-1.5 block text-sm font-medium">Observaciones <span className="font-normal text-muted-foreground">(opcional)</span></label>
              <Textarea id="obs-visita" value={b.observaciones} maxLength={1000} rows={4} onChange={(e) => setB({ ...b, observaciones: e.target.value })}
                placeholder="Grietas, drenaje, distancia al cauce… Sin nombres ni teléfonos." className="text-base md:text-base" />
            </div>
            {(rol === 'campo' || rol === 'funcionario') && (
              <FotosVisita rol={rol} idInmueble={x.id_inmueble} fotoId={fotoId} alGuardar={setFotoId} />
            )}
            <Button type="submit" className="h-12 text-base" disabled={!completo}>Revisar y confirmar</Button>
            {!completo && <p className="-mt-3 text-center text-xs text-muted-foreground">Complete estado, material, muro y reubicación.</p>}
          </form>
        ) : (
          <div className="flex flex-col gap-4 p-4">
            <p className="text-sm text-muted-foreground">Revise los datos antes de guardar:</p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
              <dt className="text-muted-foreground">Estado</dt><dd className="font-medium">{b.estado_estructural}</dd>
              <dt className="text-muted-foreground">Material</dt><dd className="font-medium">{b.material}</dd>
              <dt className="text-muted-foreground">Muro</dt><dd className="font-medium">{siNo(b.tiene_muro)}</dd>
              <dt className="text-muted-foreground">Reubicación</dt><dd className="font-medium">{siNo(b.requiere_reubicacion)}</dd>
              {b.observaciones.trim() && <><dt className="text-muted-foreground">Notas</dt><dd className="whitespace-pre-wrap">{b.observaciones.trim()}</dd></>}
              <dt className="text-muted-foreground">Foto</dt><dd className="font-medium">{fotoId ? 'Adjunta' : 'Sin foto'}</dd>
            </dl>
            <p className="text-xs text-muted-foreground">Quedará «{TEXTO_REVISION.toLowerCase()}». No cambia el puntaje del modelo.</p>
            {error && <p className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800" role="alert">{error}</p>}
            <SheetFooter className="flex-row gap-2 p-0">
              <Button variant="outline" className="h-12 flex-1 text-base" onClick={() => setPaso('datos')} disabled={paso === 'enviando'}>Corregir</Button>
              <Button className="h-12 flex-1 text-base" onClick={guardar} disabled={paso === 'enviando'}>{paso === 'enviando' ? 'Guardando…' : 'Confirmar registro'}</Button>
            </SheetFooter>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function DatosFisicos({ x }: { x: InmuebleCampo }) {
  const siNo = (v: boolean | null | undefined) => (v === true ? 'Sí' : v === false ? 'No' : 'Sin dato');
  const filas: [string, string][] = [
    ['Material', x.material_predominante ?? 'Sin dato'], ['Estado', x.estado_estructural ?? 'Sin dato'],
    ['Año', x.anio_construccion_aprox ? String(x.anio_construccion_aprox) : 'Sin dato'], ['Última visita', x.fecha_ultima_visita ?? 'Sin visita'],
    ['Pendiente', x.pendiente_terreno_pct != null ? `${x.pendiente_terreno_pct} %` : 'Sin dato'], ['Muro', siNo(x.tiene_muro_contencion)],
    ['Al cauce', x.distancia_cauce_m != null ? `${Math.round(x.distancia_cauce_m)} m` : '—'], ['A la vegetación', x.distancia_vegetacion_m != null ? `${Math.round(x.distancia_vegetacion_m)} m` : '—'],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-4">
      {filas.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>)}
    </dl>
  );
}

/* ---------- visitas pendientes ---------- */
export function TarjetaVisitas({ datos, total, nombreZona, ctx }: { datos: VisitaPendiente[]; total?: number; nombreZona?: string | null; ctx: ContextoTarjeta }) {
  const [abierto, setAbierto] = useState<VisitaPendiente | null>(null);
  const [hechas, setHechas] = useState<Record<string, string>>({});
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><HardHat className="size-3.5" aria-hidden /> Visitas técnicas{nombreZona ? ` · ${nombreZona}` : ''}</CardDescription>
        <CardTitle className="text-base">{n(total ?? datos.length)} pendientes{total && total > datos.length ? ` · primeras ${datos.length}` : ''}</CardTitle>
      </CardHeader>
      <CardContent className="px-2">
        <ul className="space-y-2">
          {datos.map((x, i) => {
            const hecha = hechas[x.id_inmueble] || x.visita_registrada?.id_visita;
            return (
              <motion.li key={x.id_inmueble} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.03 * i, duration: 0.2 }}
                className="rounded-lg border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-5 text-right text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                  <button className="font-mono text-sm font-semibold underline-offset-2 hover:underline" onClick={() => ctx.alAccion({ tipo: 'inmueble', id: x.id_inmueble, lat: x.lat, lon: x.lon, id_zona: x.id_zona })}
                    aria-label={`Ver ${x.id_inmueble} en el mapa`}>{x.id_inmueble}</button>
                  <span className="min-w-0 truncate text-sm">{x.barrio}</span>
                  <EtiquetaNivel nivel={x.nivel} tam="sm" className="ml-auto" />
                </div>
                <p className="mt-1.5 pl-7 text-xs text-muted-foreground">
                  {AMENAZA[x.tipo_amenaza]} · {x.material_predominante ?? 'material sin dato'} · estado {x.estado_estructural ?? 'sin dato'} · {x.num_personas} personas{x.num_vulnerables ? ` (${x.num_vulnerables} vulnerables)` : ''}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1 pl-7">
                  {x.motivos.map((m) => <Badge key={m} variant="outline" className="font-normal">{m}</Badge>)}
                </div>
                <div className="mt-2 flex flex-wrap gap-2 pl-7">
                  {hecha ? (
                    <Badge className="h-auto min-h-8 border-amber-300 bg-amber-50 px-2 py-1 font-normal whitespace-normal text-amber-900" variant="outline">
                      <ClipboardCheck aria-hidden /> Visita registrada · {TEXTO_REVISION.toLowerCase()}
                    </Badge>
                  ) : (
                    <Button size="sm" className="h-9" onClick={() => setAbierto(x)}><ClipboardPen /> Registrar visita</Button>
                  )}
                  <Button size="sm" variant="outline" className="h-9" onClick={() => ctx.alPreguntar(`¿Qué reviso en ${x.id_inmueble}?`)}><ClipboardCheck /> Qué revisar</Button>
                </div>
              </motion.li>
            );
          })}
        </ul>
      </CardContent>
      {abierto && (
        <FormularioVisita x={abierto} rol={ctx.rol} abierto alCerrar={() => setAbierto(null)}
          alGuardar={(id) => setHechas((h) => ({ ...h, [abierto.id_inmueble]: id }))} />
      )}
    </Card>
  );
}

/* ---------- checklist de visita ---------- */
export function TarjetaChecklist({ c, ctx }: { c: Checklist; ctx: ContextoTarjeta }) {
  const x = c.inmueble;
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [form, setForm] = useState(false);
  const [hecha, setHecha] = useState<string | null>(c.visita_registrada?.id_visita ?? null);
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><ClipboardCheck className="size-3.5" aria-hidden /> Qué revisar · {c.amenaza}</CardDescription>
        <CardTitle className="text-base">{x.id_inmueble} · {x.barrio}</CardTitle>
        <CardAction><EtiquetaNivel nivel={x.nivel} tam="sm" /></CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <DatosFisicos x={x} />
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Users className="size-3.5" aria-hidden /> {x.num_personas} personas, {x.num_vulnerables} vulnerables · medida: {MEDIDA[x.medida]?.nombre ?? x.medida}</p>
        <ul className="space-y-2">
          {c.items.map((it, i) => (
            <li key={it.tema}>
              <label className="flex min-h-11 cursor-pointer gap-3 rounded-lg border p-2.5 has-checked:border-acento/50 has-checked:bg-acento/5">
                <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--acento)]" checked={marcados.has(i)}
                  onChange={() => setMarcados((s) => { const t = new Set(s); if (t.has(i)) t.delete(i); else t.add(i); return t; })} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{it.tema}</span>
                  <span className="block text-sm">{it.pregunta}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{it.dato}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">{c.nota}</p>
      </CardContent>
      <CardFooter className="gap-2 border-t pt-3">
        {hecha ? (
          <p className="text-sm text-amber-900">Visita {hecha} registrada · {TEXTO_REVISION.toLowerCase()}.</p>
        ) : (
          <Button className="h-10" onClick={() => setForm(true)}><ClipboardPen /> Registrar visita</Button>
        )}
        <Button variant="outline" className="h-10" onClick={() => ctx.alAccion({ tipo: 'inmueble', id: x.id_inmueble, lat: x.lat, lon: x.lon, id_zona: x.id_zona })}><MapPin /> Ver en el mapa</Button>
      </CardFooter>
      {form && <FormularioVisita x={x} rol={ctx.rol} abierto alCerrar={() => setForm(false)} alGuardar={setHecha} />}
    </Card>
  );
}

/* ---------- mi barrio (ciudadanía) ---------- */
const TONO_BARRIO: Record<MiBarrio['nivel'], string> = {
  'muy alto': 'bg-red-50 border-red-200 text-red-800',
  alto: 'bg-orange-50 border-orange-200 text-orange-800',
  medio: 'bg-yellow-50 border-yellow-300 text-yellow-900',
  bajo: 'bg-blue-50 border-blue-200 text-blue-800',
};

export function TarjetaMiBarrio({ b, ctx }: { b: MiBarrio; ctx: ContextoTarjeta }) {
  const alerta = b.zonas.filter((z) => z.alerta_lluvia);
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><MapPin className="size-3.5" aria-hidden /> Su barrio</CardDescription>
        <CardTitle className="text-lg">{b.barrio}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className={cn('rounded-xl border p-4', TONO_BARRIO[b.nivel])}>
          <p className="text-sm">Nivel de riesgo</p>
          <p className="text-3xl font-semibold capitalize">{b.nivel}</p>
          <p className="mt-1 text-sm"><span className="font-semibold tabular-nums">{n(b.viviendas_alto_o_muy_alto)}</span> de <span className="tabular-nums">{n(b.viviendas)}</span> viviendas tienen riesgo alto o muy alto.</p>
        </div>
        {alerta.length > 0 ? (
          <div className="flex gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900" role="status">
            <BellRing className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div><p className="font-semibold">Hay alerta por lluvia en su zona</p>{alerta[0].accion_alerta && <p className="mt-0.5">{alerta[0].accion_alerta}</p>}</div>
          </div>
        ) : b.zonas.some((z) => z.alerta_lluvia === false) ? (
          <p className="flex items-center gap-2 text-sm"><ShieldCheck className="size-4 text-acento" aria-hidden /> Sin alerta por lluvia en la última lectura{b.fecha_lluvia ? ` (${b.fecha_lluvia})` : ''}.</p>
        ) : null}
        {b.que_hacer.map((q) => (
          <div key={q.tipo_amenaza} className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-sm font-semibold">Antes · {AMENAZA[q.tipo_amenaza] ?? q.tipo_amenaza}</p>
              <ul className="list-disc space-y-1 pl-5 text-sm">{q.antes.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
            <div>
              <p className="mb-1 text-sm font-semibold">Durante</p>
              <ul className="list-disc space-y-1 pl-5 text-sm">{q.durante.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          </div>
        ))}
      </CardContent>
      <CardFooter className="flex-wrap gap-2 border-t pt-3">
        <Button asChild className="h-11"><a href={`tel:${b.linea_emergencias}`}><Phone /> Emergencias {b.linea_emergencias}</a></Button>
        {b.zonas[0] && <Button variant="outline" className="h-11" onClick={() => ctx.alAccion({ tipo: 'zona', id_zona: b.zonas[0].id_zona })}><MapPin /> Ver mi zona</Button>}
      </CardFooter>
    </Card>
  );
}

/* ---------- ficha para la familia (/ficha) ---------- */
export function TarjetaFicha({ x, ctx }: { x: InmuebleRiesgo; ctx: ContextoTarjeta }) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><FileHeart className="size-3.5" aria-hidden /> Ficha para la familia</CardDescription>
        <CardTitle className="text-base">{x.id_inmueble} · {x.barrio}</CardTitle>
        <CardAction><EtiquetaNivel nivel={x.nivel} tam="sm" /></CardAction>
      </CardHeader>
      <CardContent className="text-sm text-muted-foreground">Texto en lenguaje sencillo, sin datos personales, listo para imprimir y entregar en la visita.</CardContent>
      <CardFooter className="border-t pt-3">
        {ctx.alFicha && <Button className="h-10" onClick={() => ctx.alFicha?.(x)}><FileHeart /> Abrir ficha imprimible</Button>}
      </CardFooter>
    </Card>
  );
}

/* ---------- calidad de datos ---------- */
export function TarjetaCalidad({ c }: { c: Calidad }) {
  const tot: [string, number][] = [['Hallazgos', c.hallazgos], ['Corregidos', c.corregidos], ['Imputados', c.imputados], ['Excluidos', c.excluidos], ['Marcados', c.marcados]];
  const reglas = [...c.por_regla].sort((a, b) => b.registros - a.registros).slice(0, 5);
  const baja = c.confiabilidad_por_zona.filter((z) => z.nivel !== 'alta');
  const eo = erroresYObservaciones(c);
  const dif = c.impacto?.diferencia;
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription className="flex items-center gap-1.5"><Database className="size-3.5" aria-hidden /> Calidad de datos</CardDescription>
        <CardTitle className="text-base">{n(eo.errores)} errores y {n(eo.observaciones)} observaciones</CardTitle>
        {c.confiabilidad_global_pct != null && <CardAction><Badge variant="outline" className="font-normal">Confiabilidad {c.confiabilidad_global_pct.toLocaleString('es-CO')} %</Badge></CardAction>}
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm font-medium">Nada se borra en silencio.</p>
        <dl className="grid grid-cols-3 gap-3 sm:grid-cols-5">
          {tot.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{k}</dt><dd className="text-xl font-semibold tabular-nums">{n(v)}</dd></div>)}
        </dl>
        <ul className="space-y-1 text-sm">
          {reglas.map((r) => (
            <li key={r.tabla + r.regla} className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate">{r.nombre}</span><span className="tabular-nums text-muted-foreground">{n(r.registros)}</span></li>
          ))}
        </ul>
        {baja.length > 0 && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Zonas con confiabilidad media o baja: {baja.map((z) => `${z.id_zona} (${z.confiable_pct} %)`).join(', ')}.</p>
        )}
        {dif && c.impacto && (
          <p className="text-xs text-muted-foreground">
            Sin validar → validado: {n(c.impacto.sin_validar.inmuebles)} → {n(c.impacto.validado.inmuebles)} inmuebles; costo {cop(c.impacto.sin_validar.costo_total_cop)} → {cop(c.impacto.validado.costo_total_cop)};
            personas que bajan de nivel {n(c.impacto.sin_validar.personas_que_bajan)} → {n(c.impacto.validado.personas_que_bajan)}.
          </p>
        )}
        {c.registro && c.registro.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">Casos ({n(c.registro.length)})</summary>
            <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-xs">
              {c.registro.map((f, i) => <li key={i}><span className="font-mono">{f.id_registro}</span> · {f.campo}: <span className="line-through">{String(f.valor_original ?? '—')}</span> → <strong>{String(f.valor_corregido ?? '—')}</strong> <span className="text-muted-foreground">({f.accion})</span></li>)}
            </ul>
          </details>
        )}
        <p className="text-xs text-muted-foreground">{c.nota}</p>
      </CardContent>
    </Card>
  );
}
