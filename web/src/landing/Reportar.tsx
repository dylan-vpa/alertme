import { useEffect, useId, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { publico, type BarrioLista, type Reporte } from '@/lib/publico';
import { obtenerUbicacionFoto, reportarConFoto } from '@/lib/fotos';
import { AdjuntarFoto } from '@/components/fotos/AdjuntarFoto';

const MAX = 400;
const fecha = (s: string) => new Date(s).toLocaleString('es-CO', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

/** Reporte ciudadano anónimo de una situación de riesgo, con radicado y consulta del estado. */
export function Reportar({ barrios, barrioInicial }: { barrios: BarrioLista[]; barrioInicial: string | null }) {
  const id = useId();
  const [tipos, setTipos] = useState<{ id: string; nombre: string }[]>([]);
  const [barrio, setBarrio] = useState(barrioInicial ?? '');
  const [tipo, setTipo] = useState('');
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<Reporte | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [foto, setFoto] = useState<Blob | null>(null);
  const [ubicar, setUbicar] = useState(false);
  const [radicado, setRadicado] = useState('');
  const [estado, setEstado] = useState<Reporte | string | null>(null);
  useEffect(() => { publico.tiposReporte().then(setTipos).catch(() => {}); }, []);
  useEffect(() => { if (barrioInicial) setBarrio(barrioInicial); }, [barrioInicial]);

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null);
    if (!barrio) return setError('Elija el barrio donde está pasando.');
    if (!tipo) return setError('Elija qué está pasando.');
    setEnviando(true);
    try {
      const datos = { barrio, tipo, descripcion: texto };
      const r = foto ? await reportarConFoto(datos, foto, ubicar ? await obtenerUbicacionFoto() : undefined) : await publico.reportar(datos);
      setOk(r); setRadicado(r.radicado); setTexto(''); setTipo(''); setFoto(null); setUbicar(false);
    }
    catch (err) { setError((err as Error).message); }
    finally { setEnviando(false); }
  };
  const consultar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!radicado.trim()) return setEstado('Escriba el número de radicado.');
    try { setEstado(await publico.estadoReporte(radicado)); } catch (err) { setEstado((err as Error).message); }
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:items-start">
      {ok ? (
        <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} role="status" className="rounded-2xl border bg-card p-6 shadow-sm">
          <CheckCircle2 className="size-8 text-acento" aria-hidden />
          <p className="titulo mt-3 text-xl font-semibold">Reporte recibido</p>
          <p className="mt-1 text-sm text-muted-foreground">Guarde este número para consultar cómo va:</p>
          <p className="titulo mt-3 inline-block rounded-xl border-2 border-dashed border-acento/50 bg-acento/5 px-4 py-2 font-mono text-2xl font-semibold tracking-wide">{ok.radicado}</p>
          <p className="mt-4 text-sm">{ok.tipo_texto} · <b>{ok.barrio}</b> · {fecha(ok.fecha)}</p>
          <p className="mt-1 text-sm text-muted-foreground">{ok.estado_texto}.</p>
          <Button variant="outline" className="mt-5" onClick={() => setOk(null)}>Hacer otro reporte</Button>
        </motion.div>
      ) : (
        <form onSubmit={enviar} noValidate className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
          <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <div className="grid gap-1.5">
              <label htmlFor={`${id}-b`} className="text-sm font-medium">¿En qué barrio?</label>
              <select id={`${id}-b`} value={barrio} onChange={(e) => setBarrio(e.target.value)}
                className="h-11 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-base outline-none focus-visible:ring-3 focus-visible:ring-ring/40">
                <option value="">Elija el barrio</option>
                {barrios.map((b) => <option key={b.nombre} value={b.nombre}>{b.nombre} · {b.localidad}</option>)}
              </select>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">¿Qué está pasando?</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {tipos.map((t) => (
                  <label key={t.id} className={cn('flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/40',
                    tipo === t.id ? 'border-acento bg-acento/5 font-medium text-acento' : 'hover:bg-muted')}>
                    <input type="radio" name={`${id}-tipo`} value={t.id} checked={tipo === t.id} onChange={() => setTipo(t.id)} className="size-4 accent-[var(--acento)]" />
                    {t.nombre}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-1.5">
              <label htmlFor={`${id}-d`} className="text-sm font-medium">Cuéntenos más <span className="font-normal text-muted-foreground">(opcional)</span></label>
              <textarea id={`${id}-d`} value={texto} maxLength={MAX} rows={3} onChange={(e) => setTexto(e.target.value)} aria-describedby={`${id}-dn`}
                placeholder="Ej.: el arroyo de la calle principal está lleno de basura desde la semana pasada."
                className="rounded-xl border border-input bg-background px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/40" />
              <p id={`${id}-dn`} className="flex justify-between gap-3 text-xs text-muted-foreground">
                <span>No escriba nombres, teléfonos ni direcciones exactas: el reporte es anónimo.</span>
                <span className="tabular-nums">{texto.length}/{MAX}</span>
              </p>
            </div>
            <div className="grid gap-1.5">
              <p className="text-sm font-medium">Foto <span className="font-normal text-muted-foreground">(opcional)</span></p>
              <AdjuntarFoto foto={foto} alCambiar={setFoto} deshabilitado={enviando} />
              {foto && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={ubicar} disabled={enviando} onChange={(e) => setUbicar(e.target.checked)} className="size-4 accent-[var(--acento)]" />
                  Compartir mi ubicación actual para que el equipo encuentre el lugar
                </label>
              )}
              <p className="text-xs text-muted-foreground">Solo el equipo de prevención ve la foto. No fotografíe personas ni placas.</p>
            </div>
            {error && <p role="alert" className="text-sm font-medium text-red-800 dark:text-red-300">{error}</p>}
            <Button type="submit" size="lg" disabled={enviando} className="h-12 rounded-xl bg-acento text-base text-acento-foreground hover:bg-acento/90">
              {enviando ? 'Enviando…' : 'Enviar reporte'}
            </Button>
            <p className="text-xs text-muted-foreground">Si hay peligro inmediato, no reporte aquí: llame al <a href="tel:123" className="font-semibold text-foreground underline underline-offset-2">123</a>.</p>
          </div>
        </form>
      )}

      <form onSubmit={consultar} className="rounded-2xl border bg-muted/40 p-5 sm:p-6">
        <p className="font-semibold">Consultar un reporte</p>
        <p className="mt-1 text-sm text-muted-foreground">Escriba el radicado que le dimos al reportar.</p>
        <label htmlFor={`${id}-r`} className="sr-only">Número de radicado</label>
        <div className="mt-3 flex gap-2">
          <input id={`${id}-r`} value={radicado} onChange={(e) => setRadicado(e.target.value)} placeholder="TP-2026-00001"
            className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-background px-3 font-mono text-base uppercase outline-none focus-visible:ring-3 focus-visible:ring-ring/40" />
          <Button type="submit" variant="outline" size="lg" className="h-11 rounded-xl"><Search data-icon="inline-start" aria-hidden />Consultar</Button>
        </div>
        <div aria-live="polite" className="mt-3 text-sm">
          {typeof estado === 'string' && <p className="text-red-800 dark:text-red-300">{estado}</p>}
          {estado && typeof estado !== 'string' && (
            <div className="rounded-xl border bg-background p-3">
              <p className="font-mono text-xs text-muted-foreground">{estado.radicado}</p>
              <p className="mt-1 font-medium">{estado.estado_texto}</p>
              <p className="mt-0.5 text-muted-foreground">{estado.tipo_texto} · {estado.barrio} · {fecha(estado.fecha)}</p>
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
