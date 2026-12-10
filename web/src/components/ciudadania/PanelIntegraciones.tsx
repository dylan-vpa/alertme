// Configuración → Integraciones: APIs en tiempo real que se encienden o apagan sin tocar código, y la fecha exacta
// de los datos de muestra que la demo presenta como «ahora». Las llaves viven solo en .env: aquí se ve el nombre
// de cada variable y si está configurada, nunca su valor.
import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, CloudRain, ExternalLink, KeyRound, Loader2, MapPinned, PlugZap, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ciudadania, type EstadoIntegraciones, type Integracion, type PruebaIntegracion } from '@/lib/ciudadania';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';

const ESTADO: Record<Integracion['estado'], { texto: string; punto: string }> = {
  activa: { texto: 'Activa', punto: 'bg-acento' },
  apagada: { texto: 'Apagada', punto: 'bg-muted-foreground/50' },
  falta_llave: { texto: 'Falta la llave en .env', punto: 'bg-amber-600' },
};
const TIPO = { direcciones: { nombre: 'Direcciones y lugares', Icono: MapPinned }, clima: { nombre: 'Clima y lluvia', Icono: CloudRain } } as const;
const aCampo = (f: string) => f.replace(' ', 'T');
const legible = (f: string | null | undefined) => (f ? new Date(f.replace(' ', 'T')).toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short' }) : '—');

export function PanelIntegraciones() {
  const [e, setE] = useState<EstadoIntegraciones | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [pruebas, setPruebas] = useState<Record<string, PruebaIntegracion>>({});
  const [fecha, setFecha] = useState('');

  const aplicar = (x: EstadoIntegraciones) => { setE(x); setFecha(aCampo(x.datos.fecha_demo)); };
  const cargar = useCallback(() => { ciudadania.integraciones().then(aplicar).catch((err) => setError(err instanceof Error ? err.message : String(err))); }, []);
  useEffect(cargar, [cargar]);

  const hacer = async (id: string, f: () => Promise<EstadoIntegraciones | void>) => {
    setOcupada(id); setError(null);
    try { const x = await f(); if (x) aplicar(x); } catch (err) { setError(err instanceof Error ? err.message : String(err)); } finally { setOcupada(null); }
  };
  const probar = (id: string) => hacer(id, async () => { const r = await ciudadania.probar(id); setPruebas((p) => ({ ...p, [id]: r })); });

  if (!e) return <p className="p-4 text-sm text-muted-foreground">{error ?? 'Cargando integraciones…'}</p>;
  const real = e.datos.modo === 'tiempo_real';

  return (
    <div className="grid gap-5">
      {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{error}</p>}

      {/* Modo de datos y fecha exacta de la demo */}
      <section aria-labelledby="modo-datos" className="rounded-xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="modo-datos" className="flex items-center gap-2 text-base font-semibold"><CalendarClock className="size-4 text-acento" aria-hidden />Datos de la demo</h2>
            <p className="mt-1 max-w-3xl text-sm text-pretty text-muted-foreground">{e.datos.nota}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs font-medium">
            <span className={cn('size-1.5 rounded-full', real ? 'bg-acento' : 'bg-amber-600')} aria-hidden />{real ? 'Clima en tiempo real' : 'Datos de muestra en fecha exacta'}
          </span>
        </div>
        <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={(ev) => { ev.preventDefault(); void hacer('fecha', () => ciudadania.fechaDemo(fecha)); }}>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Fecha y hora de la demo</span>
            <input type="datetime-local" step={3600} required value={fecha} min={aCampo(e.datos.desde)} max={aCampo(e.datos.hasta)} onChange={(ev) => setFecha(ev.target.value)}
              className="h-9 rounded-lg border border-input bg-background px-2 text-sm tabular-nums outline-none focus-visible:ring-3 focus-visible:ring-ring/40" />
          </label>
          <Button type="submit" size="sm" disabled={ocupada === 'fecha' || fecha === aCampo(e.datos.fecha_demo)}>{ocupada === 'fecha' && <Loader2 className="animate-spin" aria-hidden />}Guardar fecha</Button>
          {e.datos.hora_pico && (
            <Button type="button" size="sm" variant="outline" disabled={ocupada === 'fecha' || e.datos.fecha_demo === e.datos.hora_pico}
              onClick={() => void hacer('fecha', () => ciudadania.fechaDemo(e.datos.hora_pico!))}>Usar la hora de más lluvia</Button>
          )}
        </form>
        <p className="mt-2 text-xs text-muted-foreground">Ahora: <b className="font-medium text-foreground">{legible(e.datos.fecha_demo)}</b>. Los datos de muestra van del {legible(e.datos.desde)} al {legible(e.datos.hasta)}. La página pública y el tablero muestran esta fecha cuando el clima en tiempo real está apagado.</p>
      </section>

      {(['direcciones', 'clima'] as const).map((tipo) => {
        const { nombre, Icono } = TIPO[tipo];
        return (
          <section key={tipo} aria-labelledby={`int-${tipo}`}>
            <h2 id={`int-${tipo}`} className="mb-2 flex items-center gap-2 text-sm font-semibold"><Icono className="size-4 text-acento" aria-hidden />{nombre}</h2>
            <ul className="grid gap-3 lg:grid-cols-2">
              {e.integraciones.filter((i) => i.tipo === tipo).map((i) => {
                const p = pruebas[i.id];
                return (
                  <li key={i.id} className="flex flex-col rounded-xl border bg-card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="font-medium">{i.nombre}</h3>
                        <p className="text-xs text-muted-foreground">{i.proveedor}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2 py-0.5 text-xs font-medium"><span className={cn('size-1.5 rounded-full', ESTADO[i.estado].punto)} aria-hidden />{i.fija ? 'Siempre activa' : ESTADO[i.estado].texto}</span>
                        {!i.fija && <Switch checked={i.encendida} disabled={ocupada === i.id} aria-label={`${i.encendida ? 'Apagar' : 'Encender'} ${i.nombre}`}
                          onCheckedChange={(v) => void hacer(i.id, () => ciudadania.cambiar(i.id, v))} />}
                      </div>
                    </div>
                    <p className="mt-2 text-sm text-pretty">{i.que_hace}</p>
                    <dl className="mt-2 grid gap-1 text-xs text-muted-foreground">
                      <div><dt className="inline font-medium text-foreground/80">Qué sale de este equipo: </dt><dd className="inline">{i.envia}</dd></div>
                      <div><dt className="inline font-medium text-foreground/80">Licencia: </dt><dd className="inline">{i.licencia}</dd></div>
                    </dl>
                    {i.nota && <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">{i.nota}</p>}
                    {i.variables.length > 0 && (
                      <div className="mt-3 rounded-lg bg-muted/50 p-2.5">
                        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><KeyRound className="size-3.5" aria-hidden />Variables en .env (solo el nombre)</p>
                        <ul className="flex flex-wrap gap-1.5">
                          {i.variables.map((v) => (
                            <li key={v.nombre} className="inline-flex items-center gap-1 rounded-md border bg-background px-1.5 py-0.5 font-mono text-[0.6875rem]">
                              {v.nombre}<span className={cn('font-sans font-medium', v.configurada ? 'text-acento' : v.obligatoria ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground')}>{v.configurada ? '· sí' : v.obligatoria ? '· falta' : '· opcional'}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap items-center gap-2 pt-1">
                      <Button size="sm" variant="outline" disabled={ocupada === i.id || (!i.activa && !i.fija)} onClick={() => void probar(i.id)}>
                        {ocupada === i.id ? <Loader2 className="animate-spin" aria-hidden /> : <PlugZap aria-hidden />}Probar conexión
                      </Button>
                      <a href={i.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Sitio del proveedor<ExternalLink className="size-3" aria-hidden /><span className="sr-only"> (abre en otra pestaña)</span></a>
                    </div>
                    {p && (
                      <p role="status" className={cn('mt-2 flex items-start gap-1.5 text-xs', p.ok ? 'text-acento' : 'text-red-700 dark:text-red-300')}>
                        {p.ok ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
                        <span>{p.ok ? 'Respondió' : 'No respondió'} en {p.ms} ms. {p.detalle}</span>
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      <p className="text-xs text-pretty text-muted-foreground">Los interruptores se guardan en este equipo (data/integraciones/config.json). Para agregar una llave, escríbala en el archivo .env del servidor y reinícielo: nunca se escribe ni se muestra en esta pantalla. La mensajería (SMS, WhatsApp y llamada) y la IA se configuran en la pestaña Servicios.</p>
    </div>
  );
}
