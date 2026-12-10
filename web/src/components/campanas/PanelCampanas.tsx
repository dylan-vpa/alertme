// Panel «Campañas y alertas» (solo Prevención): plantillas de SMS, WhatsApp y guion de llamada para campañas de
// prevención y alertas, envío por barrio o zona con vista previa y aprobación humana, y la alerta temprana urgente
// cuando la lluvia real supera el umbral. Si falta la llave del proveedor, lo dice («Falta configurar …»).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Megaphone, MessagesSquare, Plus, RotateCcw, Save, Send, Trash2, X } from 'lucide-react';
import type { PropsPanel } from '@/lib/paneles';
import { cn } from '@/lib/utils';
import { nombreFuenteClima } from '@/lib/clima';
import { ErrorAviso } from '@/lib/notificaciones';
import {
  campanas, CANALES_CAMPANA, NOMBRE_CANAL, type Audiencia, type BorradorCampana, type CanalCampana, type ListaPlantillas,
  type Plantilla, type PropuestaUrgente,
} from '@/lib/campanas';
import { Button } from '../ui/button';
import { Burbuja, Contador, ICONO_CANAL } from '../agente/Plantillas';
import { Bitacora } from '../notificaciones/Bitacora';

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));
const dec = (v: number | null | undefined) => (v == null ? '—' : String(Math.round(v * 10) / 10).replace('.', ','));
const ACEPTADOS = new Set(['en_cola', 'aceptado', 'enviado', 'entregado', 'completado']);

function FaltaConfigurar({ error }: { error: ErrorAviso }) {
  return (
    <div role="alert" className="grid gap-1.5 rounded-xl border border-destructive/40 p-3 text-sm">
      <p className="font-semibold text-destructive">{error.message}</p>
      <p>No se envió ningún mensaje. El administrador del servidor debe definir en <code>.env</code>{' '}
        {error.faltantes.map((v, i) => <span key={v}>{i > 0 && ', '}<code className="font-mono text-xs">{v}</code></span>)} y reiniciar AlertMe.</p>
      <p className="text-muted-foreground">Guía: docs/integracion.md, «Avisos por SMS, llamada y WhatsApp».</p>
    </div>
  );
}

/* ---------------------------------------------------------------- alerta temprana urgente */
function AlertaUrgente({ alPreparar }: { alPreparar: (p: PropuestaUrgente) => void }) {
  const [p, setP] = useState<PropuestaUrgente | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cargar = useCallback(() => { setError(null); campanas.urgente().then(setP, (e) => setError(mensaje(e))); }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const hay = !!p?.zonas.length;
  return (
    <section aria-label="Alerta temprana urgente" className={cn('rounded-2xl border p-4', hay ? 'border-red-600/40 bg-red-600/5' : 'bg-card')}>
      <div className="flex flex-wrap items-start gap-3">
        <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-xl', hay ? 'bg-red-600 text-white' : 'bg-muted text-muted-foreground')}>
          <AlertTriangle className="size-4.5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">Alerta temprana urgente</h3>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {!p && !error && <p className="text-sm text-muted-foreground">Consultando la lluvia real por zona…</p>}
          {p && <p className="text-sm text-muted-foreground">{p.disponible ? p.mensaje : p.motivo}</p>}
          {hay && (
            <ul className="mt-2 flex flex-wrap gap-1.5 text-xs">
              {p!.zonas.map((z) => (
                <li key={z.id_zona} className="rounded-full border border-red-600/30 bg-background px-2 py-0.5">
                  {z.nombre_zona} · {dec(Math.max(z.lluvia_mm_h ?? 0, z.max_24h_mm_h ?? 0))} de {dec(z.umbral_mm_h)} mm/h
                </li>
              ))}
            </ul>
          )}
          {p?.actualizado_en && <p className="mt-1 text-xs text-muted-foreground">{nombreFuenteClima((p as { fuente?: string }).fuente)} · {new Date(p.actualizado_en).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })}{p.desactualizado ? ' · copia guardada, sin red' : ''}</p>}
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={cargar}><RotateCcw /> Actualizar</Button>
          <Button size="sm" className={cn(hay && 'bg-red-600 text-white hover:bg-red-700')} onClick={() => p && alPreparar(p)} disabled={!p}>
            <Megaphone /> {hay ? 'Preparar alerta urgente' : 'Preparar a mano'}
          </Button>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- editor de plantillas */
function EditorPlantilla({ p, info, alGuardar, alBorrar }: {
  p: Plantilla; info: ListaPlantillas; alGuardar: (p: Plantilla) => Promise<void>; alBorrar: (p: Plantilla) => Promise<void>;
}) {
  const [b, setB] = useState(p);
  const [canal, setCanal] = useState<CanalCampana>('sms');
  const [estado, setEstado] = useState<{ tono: 'ok' | 'error'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setB(p); setEstado(null); }, [p]);
  const texto = b.textos[canal] ?? '';
  const sucio = JSON.stringify(b) !== JSON.stringify(p);
  const fijar = (v: string) => setB({ ...b, textos: { ...b.textos, [canal]: v } });
  const insertar = (v: string) => {
    const el = ref.current;
    const ini = el?.selectionStart ?? texto.length, fin = el?.selectionEnd ?? texto.length;
    fijar(`${texto.slice(0, ini)}{${v}}${texto.slice(fin)}`);
    requestAnimationFrame(() => { el?.focus(); const q = ini + v.length + 2; el?.setSelectionRange(q, q); });
  };
  const actuar = async (fn: () => Promise<void>, ok: string) => {
    setOcupado(true); setEstado(null);
    try { await fn(); setEstado({ tono: 'ok', texto: ok }); } catch (e) { setEstado({ tono: 'error', texto: mensaje(e) }); } finally { setOcupado(false); }
  };
  return (
    <div className="grid gap-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <label className="grid gap-1 text-sm font-medium">Nombre
          <input value={b.nombre} onChange={(e) => setB({ ...b, nombre: e.target.value })} className="h-9 rounded-lg border bg-background px-3 font-normal" />
        </label>
        <label className="grid gap-1 text-sm font-medium">Tipo
          <select value={b.tipo} onChange={(e) => setB({ ...b, tipo: e.target.value as Plantilla['tipo'] })} className="h-9 rounded-lg border bg-background px-2 font-normal">
            {Object.entries(info.tipos).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
      <label className="grid gap-1 text-sm font-medium">Para qué sirve
        <input value={b.descripcion} onChange={(e) => setB({ ...b, descripcion: e.target.value })} className="h-9 rounded-lg border bg-background px-3 font-normal" />
      </label>
      {b.tipo === 'alerta' && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={!!b.urgente} onChange={(e) => setB({ ...b, urgente: e.target.checked })} className="size-4 accent-red-600" />
          Urgente: se envía por los tres canales y la llamada va primero
        </label>
      )}
      <div role="tablist" aria-label="Canal" className="flex gap-1 rounded-xl bg-muted p-1">
        {CANALES_CAMPANA.map((c) => {
          const I = ICONO_CANAL[c];
          return (
            <button key={c} role="tab" aria-selected={canal === c} onClick={() => setCanal(c)}
              className={cn('flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-sm', canal === c ? 'bg-background font-medium shadow-xs' : 'text-muted-foreground')}>
              <I className="size-3.5" aria-hidden /> {NOMBRE_CANAL[c]}{!b.textos[c] && <span className="text-xs">(vacío)</span>}
            </button>
          );
        })}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="grid content-start gap-2">
          <textarea ref={ref} aria-label={`Texto de ${NOMBRE_CANAL[canal]}`} value={texto} onChange={(e) => fijar(e.target.value)} rows={6}
            className="rounded-xl border bg-background p-3 text-sm leading-relaxed" />
          <Contador n={texto.length} max={info.max[canal]} sms={canal === 'sms'} />
          <div className="flex flex-wrap gap-1" aria-label="Insertar un dato">
            {Object.entries(info.variables).map(([k, v]) => (
              <button key={k} type="button" title={v} onClick={() => insertar(k)} className="rounded-full border bg-background px-2 py-0.5 font-mono text-[0.6875rem] hover:bg-muted">{`{${k}}`}</button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Los datos entre llaves se llenan por barrio al preparar el borrador (nivel, zonas y lluvia real). El SMS sale sin tildes.</p>
        </div>
        <Burbuja canal={canal} texto={texto || '(sin texto para este canal)'} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!sucio || ocupado} onClick={() => actuar(() => alGuardar(b), 'Plantilla guardada.')}>
          {ocupado ? <Loader2 className="animate-spin" /> : <Save />} Guardar
        </Button>
        {sucio && <Button size="sm" variant="ghost" onClick={() => setB(p)}>Descartar cambios</Button>}
        {(!p.fabrica || p.editada) && (
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => actuar(() => alBorrar(p), p.fabrica ? 'Se restauró el texto original.' : 'Plantilla borrada.')}>
            {p.fabrica ? <><RotateCcw /> Restaurar original</> : <><Trash2 /> Borrar</>}
          </Button>
        )}
        {estado && <p role={estado.tono === 'error' ? 'alert' : 'status'} className={cn('text-sm', estado.tono === 'error' ? 'text-destructive' : 'text-muted-foreground')}>{estado.texto}</p>}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- envío */
function Envio({ plantilla, barrios, setBarrios, canales, setCanales, todos, zonas }: {
  plantilla: Plantilla | null; barrios: string[]; setBarrios: (b: string[]) => void; canales: CanalCampana[]; setCanales: (c: CanalCampana[]) => void;
  todos: string[]; zonas: { id: string; nombre: string; barrios: string[] }[];
}) {
  const [busca, setBusca] = useState('');
  const [aud, setAud] = useState<Audiencia | null>(null);
  const [borrador, setBorrador] = useState<BorradorCampana | null>(null);
  const [resultado, setResultado] = useState<BorradorCampana | null>(null);
  const [error, setError] = useState<ErrorAviso | Error | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    setBorrador(null); setResultado(null); setError(null);
    if (!barrios.length || !canales.length) { setAud(null); return; }
    let vivo = true;
    campanas.audiencia(barrios, canales).then((a) => vivo && setAud(a), () => vivo && setAud(null));
    return () => { vivo = false; };
  }, [barrios, canales, plantilla?.id]);
  const sugeridos = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return q ? todos.filter((b) => !barrios.includes(b) && b.toLowerCase().includes(q)).slice(0, 8) : [];
  }, [busca, todos, barrios]);
  const agregar = (xs: string[]) => setBarrios([...new Set([...barrios, ...xs])].sort((a, b) => a.localeCompare(b, 'es')));
  const actuar = async (fn: () => Promise<void>) => {
    setOcupado(true); setError(null);
    try { await fn(); } catch (e) { setError(e as Error); } finally { setOcupado(false); }
  };
  const sinTexto = plantilla ? canales.filter((c) => !plantilla.textos[c]) : [];
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <p className="text-sm font-medium">Barrios ({barrios.length})</p>
        <div className="flex flex-wrap gap-1.5">
          {barrios.map((b) => (
            <span key={b} className="inline-flex items-center gap-1 rounded-full border bg-background py-0.5 pr-1 pl-2.5 text-xs">
              {b}<button aria-label={`Quitar ${b}`} onClick={() => setBarrios(barrios.filter((x) => x !== b))} className="rounded-full p-0.5 hover:bg-muted"><X className="size-3" /></button>
            </span>
          ))}
          {barrios.length > 0 && <button className="text-xs text-muted-foreground underline" onClick={() => setBarrios([])}>Quitar todos</button>}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="relative">
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar barrio…" aria-label="Buscar barrio" className="h-9 w-full rounded-lg border bg-background px-3 text-sm" />
            {sugeridos.length > 0 && (
              <ul className="absolute inset-x-0 top-10 z-10 max-h-56 overflow-auto rounded-lg border bg-popover p-1 shadow-md">
                {sugeridos.map((b) => <li key={b}><button className="w-full rounded px-2 py-1 text-left text-sm hover:bg-muted" onClick={() => { agregar([b]); setBusca(''); }}>{b}</button></li>)}
              </ul>
            )}
          </div>
          <select aria-label="Agregar los barrios de una zona" value="" onChange={(e) => { const z = zonas.find((x) => x.id === e.target.value); if (z) agregar(z.barrios); }} className="h-9 rounded-lg border bg-background px-2 text-sm">
            <option value="">Agregar los barrios de una zona…</option>
            {zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre} ({z.id})</option>)}
          </select>
        </div>
      </div>
      <fieldset className="flex flex-wrap gap-3 text-sm">
        <legend className="mb-1 font-medium">Canales</legend>
        {CANALES_CAMPANA.map((c) => (
          <label key={c} className="flex items-center gap-1.5">
            <input type="checkbox" className="size-4" checked={canales.includes(c)} onChange={(e) => setCanales(e.target.checked ? CANALES_CAMPANA.filter((x) => x === c || canales.includes(x)) : canales.filter((x) => x !== c))} />
            {NOMBRE_CANAL[c]}
          </label>
        ))}
      </fieldset>
      {aud && (
        <p className="text-sm text-muted-foreground">
          Recibirían: {aud.canales.map((c) => `${c.nombre} ${c.inscritos} inscritos y ${c.hogares} hogares`).join(' · ')}.
          {aud.hogares_sin_canal > 0 && ` ${aud.hogares_sin_canal} hogares sin canal digital: se cubren con visita o alerta general.`}
        </p>
      )}
      {sinTexto.length > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">La plantilla no tiene texto para {sinTexto.map((c) => NOMBRE_CANAL[c]).join(' ni ')}.</p>}
      {!borrador && !resultado && (
        <Button className="justify-self-start" disabled={!plantilla || !barrios.length || !canales.length || sinTexto.length > 0 || ocupado}
          onClick={() => actuar(async () => setBorrador(await campanas.borrador(plantilla!.id, barrios, canales)))}>
          {ocupado ? <Loader2 className="animate-spin" /> : <Send />} Preparar borrador
        </Button>
      )}
      {error && (error instanceof ErrorAviso && error.codigo === 'MENSAJERIA_SIN_CONFIGURAR' ? <FaltaConfigurar error={error} />
        : <p role="alert" className="text-sm text-destructive">{error.message}</p>)}
      {borrador && !resultado && (
        <div className="grid gap-3 rounded-2xl border p-3">
          <p className="text-sm font-medium">{borrador.plantilla.urgente && <span className="mr-1.5 rounded bg-red-600 px-1.5 py-0.5 text-xs text-white">URGENTE</span>}
            Borrador · {borrador.modo === 'prueba' ? `Prueba: solo a ${borrador.numeros_prueba} números autorizados` : 'Real: inscritos y hogares con consentimiento y teléfono verificado'}</p>
          <p className="text-sm text-muted-foreground">{borrador.inscritos} inscritos y {borrador.hogares} hogares en {borrador.barrios.length} barrios · {borrador.intentos} envíos listos · {borrador.rechazados} sin enviar (con su motivo en la bitácora) · vence a las {new Date(borrador.vence_en).toLocaleTimeString('es-CO', { timeStyle: 'short' })}</p>
          <div className="grid gap-3 md:grid-cols-3">
            {borrador.vista_previa.map((v) => (
              <div key={v.canal} className="grid content-start gap-1.5">
                <p className="text-xs font-medium">{v.nombre} · {v.proveedor} · ejemplo: {v.ejemplo_barrio}</p>
                <Burbuja canal={v.canal} texto={v.mensaje} />
                {v.configuracion && <p className="text-xs text-amber-700 dark:text-amber-400">{v.configuracion}</p>}
              </div>
            ))}
          </div>
          {borrador.requiere_sesion && <p className="text-sm text-amber-700 dark:text-amber-400">Para aprobar, inicie sesión con una cuenta de Prevención.</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={ocupado || borrador.requiere_sesion || !borrador.intentos} className={cn(borrador.plantilla.urgente && 'bg-red-600 text-white hover:bg-red-700')}
              onClick={() => actuar(async () => { setResultado(await campanas.aprobar(borrador.id)); setRevision((n) => n + 1); })}>
              <CheckCircle2 /> Aprobar y enviar ({borrador.intentos})
            </Button>
            <Button variant="outline" disabled={ocupado} onClick={() => actuar(async () => { await campanas.cancelar(borrador.id); setBorrador(null); setRevision((n) => n + 1); })}>Cancelar borrador</Button>
          </div>
        </div>
      )}
      {resultado && (
        <div role="status" className="grid gap-1 rounded-2xl border p-3 text-sm">
          <p className="font-medium">Campaña aprobada por {resultado.aprobado_por}.</p>
          <p className="text-muted-foreground">
            {resultado.resultados?.filter((r) => ACEPTADOS.has(r.estado)).length ?? 0} aceptados por el proveedor ·{' '}
            {resultado.resultados?.filter((r) => r.estado === 'error' || r.estado === 'rechazado').length ?? 0} sin enviar. El detalle está en la bitácora.
          </p>
          <Button size="sm" variant="outline" className="justify-self-start" onClick={() => { setResultado(null); setBorrador(null); }}>Preparar otra</Button>
        </div>
      )}
      <Bitacora revision={revision} />
    </div>
  );
}

/* ---------------------------------------------------------------- panel */
export function PanelCampanas({ d, abrirPanel }: PropsPanel) {
  const [info, setInfo] = useState<ListaPlantillas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selId, setSelId] = useState<string>('alerta-temprana-urgente');
  const [barrios, setBarrios] = useState<string[]>([]);
  const [canales, setCanales] = useState<CanalCampana[]>(['sms', 'whatsapp']);
  const [todos, setTodos] = useState<string[]>([]);
  const envio = useRef<HTMLElement>(null);
  const recargar = useCallback(() => campanas.plantillas().then(setInfo, (e) => setError(mensaje(e))), []);
  useEffect(() => { recargar(); campanas.barrios().then((xs) => setTodos(xs.map((x) => x.nombre))).catch(() => setTodos([])); }, [recargar]);
  const zonas = useMemo(() => d.plan.map((z) => ({ id: z.id_zona, nombre: z.nombre_zona, barrios: z.barrios ?? [] })).filter((z) => z.barrios.length), [d.plan]);
  const sel = info?.plantillas.find((p) => p.id === selId) ?? null;

  const nueva = async () => {
    const p = await campanas.crear({ nombre: 'Nueva campaña', tipo: 'prevencion', descripcion: '', textos: { sms: 'Gestion del Riesgo: mensaje para {barrio}. {responder}' } });
    await recargar(); setSelId(p.id);
  };
  const urgente = (p: PropuestaUrgente) => {
    setSelId('alerta-temprana-urgente');
    setCanales(['sms', 'whatsapp', 'llamada']);
    setBarrios(p.barrios);
    requestAnimationFrame(() => envio.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  if (error) return <p role="alert" className="p-4 text-sm text-destructive">{error}</p>;
  if (!info) return <div className="m-4 h-40 animate-pulse rounded-2xl bg-muted/50" aria-busy="true" aria-label="Cargando campañas" />;
  const grupos: [string, Plantilla[]][] = [['Alertas', info.plantillas.filter((p) => p.tipo === 'alerta')], ['Campañas de prevención', info.plantillas.filter((p) => p.tipo === 'prevencion')]];
  return (
    <div className="grid gap-4 p-4">
      {/* El agente ciudadano responde estos mismos canales: se prueba desde aquí (ya no tiene ícono propio en la barra). */}
      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={() => abrirPanel('agente-ciudadano')}><MessagesSquare /> Probar el agente que responde por SMS, WhatsApp y llamada</Button>
      </div>
      <AlertaUrgente alPreparar={urgente} />
      <section aria-label="Plantillas" className="grid gap-3 rounded-2xl border bg-card p-4 md:grid-cols-[14rem_1fr]">
        <nav className="grid content-start gap-3">
          {grupos.map(([t, xs]) => (
            <div key={t}>
              <p className="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{t}</p>
              <ul className="grid gap-0.5">
                {xs.map((p) => (
                  <li key={p.id}>
                    <button onClick={() => setSelId(p.id)} aria-current={p.id === selId}
                      className={cn('w-full rounded-lg px-2 py-1.5 text-left text-sm', p.id === selId ? 'bg-acento/10 font-medium text-acento' : 'hover:bg-muted')}>
                      {p.urgente && <AlertTriangle className="mr-1 inline size-3.5 text-red-600" aria-label="Urgente" />}{p.nombre}
                      {p.editada && <span className="ml-1 text-xs text-muted-foreground">(editada)</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <Button size="sm" variant="outline" onClick={() => void nueva().catch((e) => setError(mensaje(e)))}><Plus /> Nueva plantilla</Button>
        </nav>
        {sel ? (
          <EditorPlantilla p={sel} info={info}
            alGuardar={async (p) => { await campanas.guardar(p); await recargar(); }}
            alBorrar={async (p) => { const r = await campanas.borrar(p.id); await recargar(); if (r.borrada) setSelId('alerta-temprana-urgente'); }} />
        ) : <p className="text-sm text-muted-foreground">Elija una plantilla.</p>}
      </section>
      <section ref={envio} aria-label="Enviar campaña" className="grid gap-3 rounded-2xl border bg-card p-4">
        <h3 className="font-semibold">Enviar «{sel?.nombre ?? '—'}»</h3>
        <Envio plantilla={sel} barrios={barrios} setBarrios={setBarrios} canales={canales} setCanales={setCanales} todos={todos} zonas={zonas} />
      </section>
    </div>
  );
}
