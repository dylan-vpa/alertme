// Pestaña «Agente» de Configuración (solo Prevención): cómo revisa el agente (flujos de análisis editables)
// y cómo responde en el chat (tono, citas, máximo de viviendas). El modelo local se muestra solo para lectura.
import { useCallback, useEffect, useState } from 'react';
import { Bot, Cpu, Loader2, Lock, Save } from 'lucide-react';
import type { Rol, ZonaPlan } from '@/lib/types';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import type { AjustesAgente, ListaFlujos } from './tipos';
import { ErrorFlujo, apiAgente, fechaCorta } from './api';
import { EditorFlujo } from './EditorFlujo';
import { Bandeja } from './Bandeja';

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Ajustes({ rol }: { rol: Rol }) {
  const [a, setA] = useState<AjustesAgente | null>(null);
  const [borrador, setBorrador] = useState<AjustesAgente | null>(null);
  const [modelo, setModelo] = useState<string | null>(null);
  const [estado, setEstado] = useState<{ tono: 'ok' | 'error'; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    apiAgente.ajustes(rol).then((x) => { setA(x); setBorrador(x); }).catch((e) => setEstado({ tono: 'error', texto: mensaje(e) }));
    apiAgente.modeloLocal().then((e) => setModelo(e.modelos?.llm ?? null)).catch(() => setModelo(null));
  }, [rol]);
  if (!borrador || !a) return <div className="h-40 animate-pulse rounded-2xl bg-muted/50" aria-busy="true" aria-label="Cargando ajustes" />;
  const sucio = borrador.tono !== a.tono || borrador.citar_fuentes !== a.citar_fuentes || borrador.max_viviendas !== a.max_viviendas;
  const guardar = async () => {
    setGuardando(true); setEstado(null);
    try {
      const r = await apiAgente.guardarAjustes(rol, { tono: borrador.tono, citar_fuentes: borrador.citar_fuentes, max_viviendas: borrador.max_viviendas });
      setA(r); setBorrador(r); setEstado({ tono: 'ok', texto: 'Ajustes guardados. El chat los usa desde la próxima respuesta.' });
    } catch (e) { setEstado({ tono: 'error', texto: e instanceof ErrorFlujo && e.errores.length ? e.errores.join(' ') : mensaje(e) }); }
    finally { setGuardando(false); }
  };
  return (
    <section aria-labelledby="t-ajustes" className="grid gap-4 rounded-2xl border bg-card p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="t-ajustes" className="flex items-center gap-2 text-base font-semibold"><Bot className="size-[1.125rem] text-acento" aria-hidden /> Cómo responde en el chat</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">Aplica a todas las respuestas que redacta el modelo local.</p>
        </div>
        <p className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs" title="Se cambia en Servicios; aquí solo se muestra">
          <Cpu className="size-3.5 text-muted-foreground" aria-hidden /><span className="text-muted-foreground">Modelo en uso:</span> <span className="font-medium">{modelo ?? 'sin datos'}</span><Lock className="size-3 text-muted-foreground" aria-label="Solo lectura" />
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <fieldset className="grid gap-1.5">
          <legend className="mb-1 text-sm font-medium">Tono</legend>
          <div role="radiogroup" aria-label="Tono" className="inline-flex w-fit rounded-full border bg-muted/40 p-0.5">
            {(['formal', 'cercano'] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={borrador.tono === t} onClick={() => setBorrador({ ...borrador, tono: t })}
                className={cn('rounded-full px-3.5 py-1 text-sm font-medium', borrador.tono === t ? 'bg-background shadow-xs' : 'text-muted-foreground hover:text-foreground')}>
                {t === 'formal' ? 'Formal' : 'Cercano'}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{borrador.tono === 'formal' ? 'Institucional, trata de «usted».' : 'Sencillo y sin tecnicismos, trata de «usted».'}</p>
        </fieldset>
        <div className="grid gap-1.5">
          <div className="flex items-center gap-3">
            <Switch id="citar" checked={borrador.citar_fuentes} onCheckedChange={(v) => setBorrador({ ...borrador, citar_fuentes: v })} />
            <label htmlFor="citar" className="text-sm font-medium">Citar siempre las fuentes</label>
          </div>
          <p className="text-xs text-muted-foreground">Pide al modelo marcar cada dato con su fuente, como [1]. Las fuentes se listan bajo cada respuesta de todos modos.</p>
        </div>
        <label className="grid content-start gap-1.5 text-sm font-medium">Máximo de viviendas por respuesta
          <input type="number" min={1} max={50} value={borrador.max_viviendas} onChange={(e) => setBorrador({ ...borrador, max_viviendas: Number(e.target.value) })}
            className="h-9 w-24 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30" />
          <span className="text-xs font-normal text-muted-foreground">Listas de visitas y priorizaciones. De 1 a 50.</span>
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <p className="text-xs text-muted-foreground">Última vez: {a.actualizado_por ?? 'sistema'}, {fechaCorta(a.actualizado)}</p>
        <div className="flex items-center gap-3">
          <span aria-live="polite" className={cn('text-xs', estado?.tono === 'error' ? 'text-red-700 dark:text-red-400' : 'text-acento')}>{estado?.texto}</span>
          <Button size="sm" disabled={!sucio || guardando} onClick={guardar} className="bg-acento text-acento-foreground hover:bg-acento/90">{guardando ? <Loader2 className="animate-spin" /> : <Save />} Guardar ajustes</Button>
        </div>
      </div>
    </section>
  );
}

export function PanelAgente({ rol }: { rol: Rol }) {
  const [lista, setLista] = useState<ListaFlujos | null>(null);
  const [plan, setPlan] = useState<ZonaPlan[]>([]);
  const [sel, setSel] = useState<string | null>(() => { try { return localStorage.getItem('agente:flujo'); } catch { return null; } });
  const [error, setError] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState<string | null>(null);
  const [version, setVersion] = useState(0); // fuerza a recargar el editor tras activar/desactivar desde la lista
  const [recargaBandeja, setRecargaBandeja] = useState(0);

  const leer = useCallback(() => apiAgente.listar(rol).then((l) => { setLista(l); setError(null); }).catch((e) => setError(mensaje(e))), [rol]);
  useEffect(() => { leer(); api.plan(rol).then(setPlan).catch(() => setPlan([])); }, [leer, rol]);
  useEffect(() => { try { if (sel) localStorage.setItem('agente:flujo', sel); } catch { /* sin almacenamiento */ } }, [sel]);

  const actual = lista?.flujos.find((f) => f.id === sel) ?? lista?.flujos[0] ?? null;
  const activar = async (id: string, activo: boolean, v: number) => {
    setCambiando(id);
    try { await apiAgente.activar(rol, id, activo, v); await leer(); setVersion((x) => x + 1); }
    catch (e) { setError(mensaje(e)); } finally { setCambiando(null); }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Agente</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Cómo revisa el agente el territorio: qué mira, cuándo, a quién avisa y con qué mensaje. Cada cambio queda guardado con su versión y su autor. Los avisos a hogares siempre esperan la aprobación de una persona.</p>
      </div>
      {error && <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{error}</p>}

      <section aria-labelledby="t-flujos" className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="grid content-start gap-2">
          <h3 id="t-flujos" className="text-base font-semibold">Flujos de análisis</h3>
          {!lista && !error && [0, 1, 2, 3].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted/50" />)}
          <ul className="grid gap-2" aria-label="Flujos">
            {lista?.flujos.map((f) => {
              const elegido = actual?.id === f.id;
              return (
                <li key={f.id} className={cn('rounded-2xl border bg-card p-3 shadow-xs transition-colors', elegido ? 'border-acento ring-1 ring-acento/40' : 'hover:border-acento/40')}>
                  <div className="flex items-start gap-3">
                    <button type="button" onClick={() => setSel(f.id)} aria-current={elegido ? 'true' : undefined} className="min-w-0 flex-1 rounded-lg text-left focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="block text-sm font-semibold">{f.nombre}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {lista.catalogo.disparadores[f.disparador].nombre} · {f.canales.map((k) => lista.catalogo.canales[k].nombre).join(', ')}
                      </span>
                      {f.aprobacion_humana && <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-amber-600/40 px-2 py-0.5 text-[0.6875rem] font-medium text-amber-800 dark:text-amber-300"><Lock className="size-3" aria-hidden /> Con aprobación humana</span>}
                    </button>
                    <div className="flex flex-col items-end gap-1">
                      <Switch checked={f.activo} disabled={cambiando === f.id} onCheckedChange={(v) => activar(f.id, v, f.version)} aria-label={`${f.activo ? 'Desactivar' : 'Activar'} ${f.nombre}`} />
                      <span className="text-[0.6875rem] text-muted-foreground">{f.activo ? 'Activo' : 'Apagado'}</span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="min-w-0 rounded-2xl border bg-card/50 p-4 sm:p-5">
          {lista && actual && <EditorFlujo key={`${actual.id}-${version}`} rol={rol} id={actual.id} lista={lista} plan={plan} alGuardar={leer} alEjecutar={() => setRecargaBandeja((x) => x + 1)} />}
        </div>
      </section>

      <Bandeja rol={rol} recarga={recargaBandeja} />

      <Ajustes rol={rol} />
    </div>
  );
}
