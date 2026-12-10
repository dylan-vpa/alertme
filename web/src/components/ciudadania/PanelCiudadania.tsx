// Ciudadanía (solo Prevención): quién se inscribió a las alertas desde la landing y qué se está consultando.
// Teléfonos enmascarados y ubicación a nivel de cuadra; las consultas son conteos anónimos (sin direcciones).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, Home, Loader2, MapPin, RefreshCw, Search, ShieldCheck, Users } from 'lucide-react';
import type { PropsPanel } from '@/lib/paneles';
import { cn } from '@/lib/utils';
import { ciudadania, type Conteo, type ResumenConsultas, type ResumenInscripciones } from '@/lib/ciudadania';
import { Button } from '../ui/button';
import { ReportesCiudadanos } from './ReportesCiudadanos';

const CANAL: Record<string, string> = { whatsapp: 'WhatsApp', sms: 'SMS', llamada: 'Llamada' };
const TONO: Record<string, string> = { dentro_alta: 'bg-red-600', dentro_media: 'bg-orange-500', cerca: 'bg-yellow-500', fuera: 'bg-blue-500', ficha: 'bg-teal-600', sin_ubicar: 'bg-zinc-400', por_barrio: 'bg-teal-600' };
const fecha = (iso: string) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
const diaCorto = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });

function Cifra({ Icono, valor, texto }: { Icono: typeof Users; valor: number; texto: string }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icono className="size-3.5" aria-hidden />{texto}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{valor.toLocaleString('es-CO')}</p>
    </div>
  );
}

/** Barras horizontales con cifra: nunca solo color. */
function Barras({ titulo, filas, vacio }: { titulo: string; filas: Conteo[]; vacio: string }) {
  const max = Math.max(1, ...filas.map((f) => f.total));
  return (
    <section className="rounded-xl border bg-card p-3">
      <h3 className="text-sm font-medium">{titulo}</h3>
      {filas.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">{vacio}</p> : (
        <ul className="mt-2 space-y-1.5">
          {filas.slice(0, 8).map((f) => (
            <li key={f.id} className="text-sm">
              <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate">{f.nombre}</span><span className="font-medium tabular-nums">{f.total}</span></div>
              <div className="mt-0.5 h-1.5 rounded-full bg-muted"><div className={cn('h-full rounded-full', TONO[f.id] ?? 'bg-teal-600')} style={{ width: `${Math.max(4, (100 * f.total) / max)}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PanelCiudadania({ alZona, abrirPanel }: PropsPanel) {
  const [ins, setIns] = useState<ResumenInscripciones | null>(null);
  const [con, setCon] = useState<ResumenConsultas | null>(null);
  const [dias, setDias] = useState(30);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [filtro, setFiltro] = useState('');
  const [revision, setRevision] = useState(0);

  const cargar = useCallback(async () => {
    setCargando(true); setError(null);
    try { const [a, b] = await Promise.all([ciudadania.inscripciones(), ciudadania.consultas(dias)]); setIns(a); setCon(b); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setCargando(false); }
  }, [dias]);
  useEffect(() => { void cargar(); }, [cargar]);
  const actualizar = () => { setRevision((n) => n + 1); void cargar(); };

  const filas = useMemo(() => {
    const t = filtro.trim().toLowerCase();
    const todas = ins?.inscripciones ?? [];
    return t ? todas.filter((f) => [f.barrio, f.referencia, f.nombre_zona, f.exposicion_texto, CANAL[f.canal]].some((x) => x?.toLowerCase().includes(t))) : todas;
  }, [ins, filtro]);
  const maxDia = Math.max(1, ...(con?.por_dia.map((d) => d.total) ?? [1]));

  return (
    <div className="grid gap-4 p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-pretty text-muted-foreground">Lo que llega de la ciudadanía por la web, WhatsApp, SMS y Telegram: reportes de casos (validados con la foto y la ubicación), personas inscritas a alertas y consultas de riesgo.</p>
        {/* La búsqueda de un predio por dirección vive aquí (ya no tiene ícono propio en la barra). */}
        <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => abrirPanel('predio')}><Home aria-hidden />Buscar un predio por dirección</Button>
        <Button variant="outline" size="sm" onClick={actualizar} disabled={cargando}>{cargando ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}Actualizar</Button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{error}</p>}

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Cifra Icono={BellRing} valor={ins?.total ?? 0} texto="Inscritos a alertas" />
        <Cifra Icono={MapPin} valor={ins?.en_zona ?? 0} texto="Inscritos dentro de una zona" />
        <Cifra Icono={Search} valor={con?.total ?? 0} texto={`Consultas en ${con?.dias ?? dias} días`} />
        <Cifra Icono={Users} valor={con?.en_zona ?? 0} texto="Consultas dentro de una zona" />
      </div>

      <ReportesCiudadanos revision={revision} />

      {/* Consultas por día */}
      <section className="rounded-xl border bg-card p-3" aria-labelledby="consultas-dia">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="consultas-dia" className="text-sm font-medium">Consultas de riesgo por día <span className="font-normal text-muted-foreground">· hoy: {con?.hoy ?? 0}</span></h3>
          <div role="group" aria-label="Periodo" className="inline-flex rounded-lg border p-0.5 text-xs">
            {[7, 30, 90].map((d) => (
              <button key={d} type="button" aria-pressed={dias === d} onClick={() => setDias(d)}
                className={cn('rounded-md px-2 py-1 font-medium', dias === d ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground')}>{d} días</button>
            ))}
          </div>
        </div>
        {con && con.total > 0 ? (
          <>
            <div className="mt-3 flex h-24 items-end gap-px" role="img" aria-label={`Consultas por día en los últimos ${con.dias} días: ${con.total} en total, ${con.hoy} hoy.`}>
              {con.por_dia.map((d) => (
                <div key={d.dia} title={`${diaCorto(d.dia)}: ${d.total}`} className="flex-1 rounded-t-sm bg-teal-600/80" style={{ height: `${d.total ? Math.max(6, (100 * d.total) / maxDia) : 1.5}%`, opacity: d.total ? 1 : 0.25 }} />
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[0.6875rem] text-muted-foreground"><span>{diaCorto(con.por_dia[0].dia)}</span><span>{diaCorto(con.por_dia[con.por_dia.length - 1].dia)}</span></div>
          </>
        ) : <p className="mt-2 text-sm text-muted-foreground">Todavía no hay consultas en este periodo. Aparecen aquí cuando alguien busca una dirección, un barrio o toca el mapa en la página pública.</p>}
      </section>

      <div className="grid gap-2 md:grid-cols-3">
        <Barras titulo="Cómo buscan" filas={con?.por_origen ?? []} vacio="Sin consultas." />
        <Barras titulo="Qué resultado obtienen" filas={con?.por_exposicion ?? []} vacio="Sin consultas." />
        <Barras titulo="Zonas más consultadas" filas={con?.por_zona ?? []} vacio="Ninguna consulta ha caído en una zona." />
      </div>

      {/* Inscripciones */}
      <section className="rounded-xl border bg-card" aria-labelledby="inscritos-t">
        <div className="flex flex-wrap items-center justify-between gap-2 p-3">
          <h3 id="inscritos-t" className="text-sm font-medium">Personas inscritas a alertas <span className="font-normal text-muted-foreground">· {filas.length}{filtro ? ` de ${ins?.total ?? 0}` : ''}</span></h3>
          <label className="relative block">
            <span className="sr-only">Filtrar inscritos</span>
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Barrio, zona o dirección"
              className="h-8 w-56 rounded-lg border border-input bg-background pr-2 pl-7 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40" />
          </label>
        </div>
        {filas.length === 0 ? (
          <p className="border-t p-3 text-sm text-muted-foreground">{ins?.total ? 'Ningún inscrito coincide con el filtro.' : 'Todavía no hay inscritos. Aparecen aquí cuando alguien completa «Recibir alertas» en la página pública.'}</p>
        ) : (
          <div className="overflow-x-auto border-t">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>{['Fecha', 'Dirección o barrio', 'Zona de amenaza', 'Exposición', 'Canal', 'Teléfono'].map((h) => <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {filas.slice(0, 200).map((f, i) => (
                  <tr key={`${f.creado}-${i}`} className="border-t">
                    <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{fecha(f.creado)}</td>
                    <td className="px-3 py-2"><span className="font-medium">{f.referencia ?? f.barrio}</span>{f.referencia && <span className="block text-xs text-muted-foreground">{f.barrio}</span>}</td>
                    <td className="px-3 py-2">{f.id_zona ? <button type="button" onClick={() => alZona(f.id_zona!)} className="text-left underline underline-offset-4 hover:text-acento">{f.nombre_zona}</button> : <span className="text-muted-foreground">—</span>}</td>
                    <td className="px-3 py-2"><span className="inline-flex items-center gap-1.5"><span className={cn('size-2 rounded-full', TONO[f.exposicion ?? 'por_barrio'] ?? 'bg-zinc-400')} aria-hidden />{f.exposicion_texto}</span></td>
                    <td className="px-3 py-2">{CANAL[f.canal] ?? f.canal}</td>
                    <td className="px-3 py-2 font-mono text-xs tabular-nums">{f.telefono ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="flex items-start gap-1.5 text-xs text-pretty text-muted-foreground"><ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-acento" aria-hidden />{ins?.nota} {con?.nota}</p>
    </div>
  );
}
