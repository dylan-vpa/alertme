// Tarjetas de las herramientas del agente: el PDF del plan (/pdf), una dirección (/direccion) y un barrio (/barrio).
// Solo muestran datos públicos o agregados: el punto consultado, la geografía real (POT, arroyos, plan comunitario)
// y las cifras por barrio de la muestra. Nunca datos de una vivienda.
import { FileText, Home, MapPin, Phone, Route, ShieldAlert, Waves } from 'lucide-react';
import type { BarrioChat, DireccionChat, Documento } from '@/lib/chat';
import { AMENAZA, n } from '@/lib/dominio';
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
