// Paneles del ciclo de punta a punta: «Ciclo de alertas» (analizar → medir → alertar → avisar), «Predio por dirección»
// (la tarjeta de cada predio y sus hogares) y «Plan territorial» (qué puede pasar y qué hacer, por zona).
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Activity, CalendarRange, CheckCircle2, CircleAlert, CircleDashed, Home, Loader2, MapPin, Play, Search } from 'lucide-react';
import { registrarPanel, type PropsPanel } from '@/lib/paneles';
import { AMENAZA, MEDIDA, cop, n } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { Boton } from '../ui/boton';
import { BotonDescarga } from '../ui/boton-descarga';
import { EtiquetaNivel } from '../ui/nivel';
import {
  buscarPredios, correrCiclo, leerMonitoreo, leerPlanTerritorial,
  type AvisoCiclo, type BusquedaPredios, type EstadoMonitoreo, type PlanTerritorial, type ZonaAlerta,
} from '@/lib/monitoreo';

const Envoltura = ({ children }: { children: ReactNode }) => (
  <div className="scroll-fino absolute inset-0 overflow-y-auto bg-background"><div className="mx-auto max-w-4xl p-4 @2xl:p-6">{children}</div></div>
);
const Fallo = ({ texto }: { texto: string }) => <p role="alert" className="mt-3 rounded-lg border border-critico/40 bg-critico/10 p-3 text-sm">{texto}</p>;
const hora = (iso: string) => new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' });

/* ---------------------------------------------------------------- ciclo */
const ESTADO_AVISO: Record<string, string> = {
  finalizado: 'Enviado', seguimiento: 'En seguimiento', procesando: 'Enviando', ya_avisado: 'Ya avisado para esta hora',
  requiere_aprobacion: 'Espera aprobación', sin_configurar: 'Falta configurar', sin_destinatarios: 'Sin hogares que acepten avisos', error: 'Error',
};
const ESTADO_ENVIO: Record<string, string> = {
  en_cola: 'en cola', aceptado: 'aceptado', enviado: 'enviado', entregado: 'entregado', completado: 'completado', rechazado: 'no enviado', error: 'error', pendiente: 'pendiente',
};
const CANAL: Record<string, string> = { sms: 'SMS', whatsapp: 'WhatsApp', llamada: 'Llamada' };

export function PanelCiclo({ rol }: PropsPanel) {
  const [estado, setEstado] = useState<EstadoMonitoreo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [corriendo, setCorriendo] = useState(false);
  useEffect(() => { leerMonitoreo(rol).then(setEstado, (e: Error) => setError(e.message)); }, [rol]);
  const correr = useCallback(async () => {
    setCorriendo(true); setError(null);
    try { setEstado(await correrCiclo(rol)); } catch (e) { setError((e as Error).message); } finally { setCorriendo(false); }
  }, [rol]);
  const c = estado?.ultimo;
  const paso = (id: string) => c?.pasos.find((p) => p.id === id);
  const zonas = (paso('alertar')?.datos.zonas ?? []) as ZonaAlerta[];
  const avisos = (paso('avisar')?.datos.avisos ?? []) as AvisoCiclo[];

  return (
    <Envoltura>
      <h1 className="text-xl font-semibold tracking-tight">Ciclo de alertas</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        AlertMe analiza los datos, calcula las métricas, compara la lluvia con el umbral de cada zona y avisa.
        {estado?.activo ? ` Corre solo cada ${estado.intervalo_min} min.` : ' El ciclo automático está apagado (MONITOREO=off).'}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Boton variante="primario" onClick={correr} disabled={corriendo}>
          {corriendo ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />} Correr el ciclo ahora
        </Boton>
        {c && <span className="text-sm text-muted-foreground">Última corrida: {hora(c.corrido_en)} · {c.origen} · {c.ms} ms</span>}
      </div>
      {c?.modo === 'prueba' && (
        <p className="mt-3 rounded-lg border bg-card p-3 text-sm">
          <strong>Modo prueba.</strong> Los avisos salen solos, pero solo a {c.mensajeria.numeros_prueba} número{c.mensajeria.numeros_prueba === 1 ? '' : 's'} autorizado{c.mensajeria.numeros_prueba === 1 ? '' : 's'} (NOTIF_NUMEROS_PRUEBA). Ningún hogar recibe nada.
        </p>
      )}
      {c?.modo === 'real' && <p className="mt-3 rounded-lg border bg-card p-3 text-sm"><strong>Modo real.</strong> Los avisos esperan la aprobación de Prevención en Avisos.</p>}
      {error && <Fallo texto={error} />}
      {!c && !error && <p className="mt-4 text-sm text-muted-foreground">{estado ? 'El ciclo todavía no ha corrido.' : 'Cargando…'}</p>}

      {c && (
        <ol className="mt-5 space-y-3">
          {c.pasos.map((p, i) => (
            <li key={p.id} className="rounded-xl border bg-card p-4 shadow-xs">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-menta/15 text-xs font-semibold text-menta">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-medium">{p.nombre}</h2>
                  <p className="mt-0.5 text-sm text-tinta-2">{p.resumen}</p>
                  {p.id === 'alertar' && zonas.length > 0 && (
                    <ul className="mt-3 space-y-2">
                      {zonas.map((z) => (
                        <li key={z.id_zona} className="rounded-lg border p-3 text-sm">
                          <div className="font-medium">{z.nombre_zona} <span className="text-muted-foreground">({z.id_zona} · {AMENAZA[z.tipo_amenaza] ?? z.tipo_amenaza})</span></div>
                          <div className="mt-1 text-tinta-2">
                            Lluvia <span className="num">{z.lluvia_mm_h ?? '—'}</span> mm/h de un umbral de <span className="num">{z.umbral ?? '—'}</span> mm/h ({z.pct_umbral ?? '—'} %).
                            {' '}{n(z.exposicion.personas)} personas en {n(z.exposicion.inmuebles)} inmuebles; {z.exposicion.criticos} críticos y {z.exposicion.altos} altos;
                            {' '}{z.exposicion.hogares_con_consentimiento} de {z.exposicion.hogares} hogares aceptan avisos.
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {p.id === 'avisar' && avisos.length > 0 && (
                    <ul className="mt-3 space-y-2">
                      {avisos.map((a) => (
                        <li key={a.id_zona} className="rounded-lg border p-3 text-sm">
                          <div className="flex flex-wrap items-center gap-2">
                            {a.estado === 'finalizado' || a.estado === 'seguimiento' ? <CheckCircle2 className="size-4 text-menta" /> : a.estado === 'ya_avisado' ? <CircleDashed className="size-4 text-muted-foreground" /> : <CircleAlert className="size-4 text-amber-600" />}
                            <span className="font-medium">{a.nombre_zona}</span>
                            {a.nivel && <EtiquetaNivel nivel={a.nivel} tam="sm" />}
                            <span className="text-muted-foreground">· {ESTADO_AVISO[a.estado] ?? a.estado}</span>
                          </div>
                          {a.motivo && <p className="mt-1 text-tinta-2">{a.motivo}</p>}
                          {a.resultados && a.resultados.length > 0 && (
                            <ul className="mt-2 space-y-0.5">
                              {a.resultados.map((r, k) => (
                                <li key={k} className="text-tinta-2">
                                  {CANAL[r.canal] ?? r.canal} a {r.telefono ?? '—'}: <strong className={cn(['rechazado', 'error'].includes(r.estado) ? 'text-amber-700' : 'text-menta')}>{ESTADO_ENVIO[r.estado] ?? r.estado}</strong>
                                  {r.servicio ? ` (${r.servicio})` : ''}{r.motivo ? `. ${r.motivo}` : ''}
                                </li>
                              ))}
                            </ul>
                          )}
                          {a.mensaje && <p className="mt-2 rounded bg-muted p-2 text-xs">{a.mensaje}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
      {c && (
        <section className="mt-5 rounded-xl border bg-card p-4 text-sm">
          <h2 className="font-medium">Canales</h2>
          <ul className="mt-2 space-y-1">
            {c.mensajeria.canales.map((k) => (
              <li key={k.id}>{CANAL[k.id] ?? k.id} por {k.nombre_proveedor}: {k.configurado ? <span className="text-menta">listo</span> : <span className="text-amber-700">{k.aviso}{k.faltantes.length ? ` (${k.faltantes.join(', ')})` : ''}</span>}</li>
            ))}
          </ul>
        </section>
      )}
    </Envoltura>
  );
}

/* ---------------------------------------------------------------- predio por dirección */
function PanelPredio({ rol, params, alInmueble }: PropsPanel) {
  const [texto, setTexto] = useState(typeof params.direccion === 'string' ? params.direccion : '');
  const [res, setRes] = useState<BusquedaPredios | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const buscar = useCallback(async (q: string) => {
    if (!q.trim()) return;
    setCargando(true); setError(null);
    try { setRes(await buscarPredios(rol, q)); } catch (e) { setError((e as Error).message); } finally { setCargando(false); }
  }, [rol]);
  useEffect(() => { if (typeof params.direccion === 'string') void buscar(params.direccion); }, [params.direccion, buscar]);
  const enviar = (e: FormEvent) => { e.preventDefault(); void buscar(texto); };

  return (
    <Envoltura>
      <h1 className="text-xl font-semibold tracking-tight">Predio por dirección</h1>
      <p className="mt-1 text-sm text-muted-foreground">Escriba la dirección del predio para ver su riesgo, sus hogares y la ficha para entregar a la familia.</p>
      <form onSubmit={enviar} className="mt-4 flex gap-2">
        <label className="sr-only" htmlFor="direccion-predio">Dirección</label>
        <input id="direccion-predio" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Calle 60 # 28-12"
          className="h-10 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm" autoComplete="off" />
        <Boton variante="primario" type="submit" disabled={cargando}>{cargando ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Buscar</Boton>
      </form>
      {error && <Fallo texto={error} />}
      {res?.mensaje && <p className="mt-3 text-sm text-tinta-2">{res.mensaje}</p>}
      {res && (
        <ul className="mt-4 space-y-3">
          {res.predios.map((p) => (
            <li key={p.id_inmueble} className="rounded-xl border bg-card p-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 font-medium"><MapPin className="size-4 text-menta" /> {p.direccion}</div>
                  <div className="mt-0.5 text-sm text-muted-foreground">{p.barrio} · {p.localidad} · {p.id_zona} ({AMENAZA[p.tipo_amenaza] ?? p.tipo_amenaza})</div>
                </div>
                <EtiquetaNivel nivel={p.nivel} sufijo={` · ${Math.round(p.puntaje)}`} />
              </div>
              <div className="mt-2 text-sm text-tinta-2">
                {n(p.num_personas)} personas{p.num_hogares != null ? ` en ${p.num_hogares} hogar${p.num_hogares === 1 ? '' : 'es'}` : ''}. Medida del plan: <strong>{MEDIDA[p.medida as keyof typeof MEDIDA]?.nombre ?? p.medida}</strong>.
              </div>
              {alInmueble && (
                <Boton className="mt-3" tam="sm" onClick={() => alInmueble(p.id_inmueble)}><Home className="size-4" /> Abrir la tarjeta del predio ({p.id_inmueble})</Boton>
              )}
            </li>
          ))}
        </ul>
      )}
    </Envoltura>
  );
}

/* ---------------------------------------------------------------- plan territorial */
const COLOR_PRIORIDAD: Record<string, string> = { 'muy alta': 'bg-critico/15 text-critico', alta: 'bg-amber-500/15 text-amber-700', media: 'bg-muted text-tinta-2', baja: 'bg-muted text-muted-foreground' };

export function PanelPlanTerritorial({ rol, alZona }: PropsPanel) {
  const [plan, setPlan] = useState<PlanTerritorial | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  useEffect(() => { leerPlanTerritorial(rol).then((p) => { setPlan(p); setAbierta(p.zonas[0]?.id_zona ?? null); }, (e: Error) => setError(e.message)); }, [rol]);
  if (error) return <Envoltura><Fallo texto={error} /></Envoltura>;
  if (!plan) return <Envoltura><p className="text-sm text-muted-foreground">Cargando el plan…</p></Envoltura>;
  const t = plan.totales;
  const max = Math.max(...plan.temporadas.por_mes.map((m) => m.eventos), 1);

  return (
    <Envoltura>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Plan de prevención y acción territorial</h1>
        <BotonDescarga variante="primario" ruta="/api/documentos/plan" rol={rol} nombre="plan-de-prevencion-territorial">Descargar plan completo (PDF)</BotonDescarga>
      </div>
      <p className="mt-1 text-sm text-tinta-2">{plan.resumen}</p>
      <div className="mt-4 grid grid-cols-2 gap-3 @2xl:grid-cols-4">
        {[
          ['Emergencias esperadas en un año', n(t.emergencias_esperadas_anio)],
          ['Personas afectadas por año', n(t.personas_afectadas_anio)],
          ['Viviendas en riesgo sin visita', n(t.viviendas_sin_visita)],
          ['Costo del plan', cop(t.costo_total_cop)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border bg-card p-3"><div className="titulo num text-2xl font-semibold">{v}</div><div className="text-xs text-muted-foreground">{k}</div></div>
        ))}
      </div>

      <section className="mt-5 rounded-xl border bg-card p-4">
        <h2 className="flex items-center gap-2 font-medium"><CalendarRange className="size-4 text-menta" /> Cuándo pasa: emergencias por mes ({plan.periodo_historico.desde}–{plan.periodo_historico.hasta})</h2>
        <div className="mt-3 flex h-24 items-end gap-1" role="img" aria-label={`Meses más críticos: ${plan.temporadas.meses_criticos.join(', ')}`}>
          {plan.temporadas.por_mes.map((m) => (
            <div key={m.mes} className="flex flex-1 flex-col items-center gap-1">
              <div className={cn('w-full rounded-t', plan.temporadas.meses_criticos.includes(m.mes) ? 'bg-critico/70' : 'bg-muted-foreground/30')} style={{ height: `${(m.eventos / max) * 72}px` }} title={`${m.mes}: ${m.eventos}`} />
              <span className="text-[10px] text-muted-foreground">{m.mes.slice(0, 3)}</span>
            </div>
          ))}
        </div>
        <ul className="mt-4 space-y-1 text-sm">
          {plan.calendario.map((c) => <li key={c.cuando}><strong>{c.cuando}:</strong> {c.que}</li>)}
        </ul>
      </section>

      <h2 className="mt-6 font-medium">Zonas en orden de prioridad</h2>
      <ul className="mt-2 space-y-2">
        {plan.zonas.map((z) => {
          const abiertaZ = abierta === z.id_zona;
          return (
            <li key={z.id_zona} className="rounded-xl border bg-card">
              <button type="button" className="flex w-full items-start justify-between gap-3 p-4 text-left" aria-expanded={abiertaZ} onClick={() => setAbierta(abiertaZ ? null : z.id_zona)}>
                <div>
                  <div className="font-medium">{z.nombre_zona}</div>
                  <div className="text-sm text-muted-foreground">{z.id_zona} · {z.barrios.join(', ')} · {z.proyeccion.probabilidad_proximo_anio_pct} % de probabilidad de emergencia en un año</div>
                </div>
                <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs font-medium', COLOR_PRIORIDAD[z.prioridad])}>Prioridad {z.prioridad}</span>
              </button>
              {abiertaZ && (
                <div className="border-t p-4">
                  <p className="text-sm text-tinta-2">{z.escenario}</p>
                  <ol className="mt-3 space-y-2">
                    {z.acciones.map((a, i) => (
                      <li key={i} className="rounded-lg border p-3 text-sm">
                        <div className="text-xs font-medium text-menta">{a.proceso} · {a.horizonte}</div>
                        <div className="mt-1">{a.accion}</div>
                        <div className="mt-1 text-xs text-muted-foreground">Responsable: {a.responsable} · Meta: {a.meta} · Indicador: {a.indicador}{a.costo_cop ? ` · Costo: ${cop(a.costo_cop)}` : ''}</div>
                      </li>
                    ))}
                  </ol>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Boton tam="sm" onClick={() => alZona(z.id_zona)}><MapPin className="size-4" /> Ver la zona en el mapa</Boton>
                    <BotonDescarga ruta={`/api/documentos/plan/${z.id_zona}`} rol={rol} nombre={`plan-${z.id_zona.toLowerCase()}`}>Descargar PDF de la zona</BotonDescarga>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <section className="mt-6 text-xs text-muted-foreground">
        <p>{plan.nota}</p>
        <h2 className="mt-2 font-medium text-tinta-2">Fuentes</h2>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          {plan.fuentes.map((f) => <li key={f.titulo}>{f.url ? <a className="underline" href={f.url} target="_blank" rel="noreferrer">{f.titulo}</a> : `${f.titulo} (base de conocimiento)`}</li>)}
        </ul>
      </section>
    </Envoltura>
  );
}

registrarPanel({
  // Vive como pestaña de la ventana «Alertas» (App la abre ahí); aquí queda para la paleta y el chat.
  id: 'ciclo', titulo: 'Ciclo de alertas', icono: Activity, orden: 7, roles: ['funcionario'], accion: true, secundario: true,
  descripcion: 'Analizar, medir, alertar y avisar: qué hizo AlertMe en la última corrida',
  palabras: ['monitoreo', 'ciclo', 'automatico', 'avisos', 'sms', 'whatsapp', 'notificar', 'prueba', 'metricas'],
  componente: () => null,
});
registrarPanel({
  id: 'predio', titulo: 'Predio por dirección', icono: Home, orden: 8, roles: ['funcionario', 'campo'], secundario: true,
  descripcion: 'Tarjeta del predio y sus hogares buscando por dirección',
  palabras: ['direccion', 'predio', 'ciudadano', 'tarjeta', 'ficha', 'buscar', 'vivienda', 'hogar'],
  componente: PanelPredio,
});
registrarPanel({
  // Vive como pestaña de la ventana «Plan» (App la abre ahí); aquí queda para la paleta y el chat.
  id: 'plan-territorial', titulo: 'Plan territorial', icono: CalendarRange, orden: 3, roles: ['funcionario', 'campo'], accion: true, secundario: true,
  descripcion: 'Qué puede pasar en cada zona y el plan de prevención y acción',
  palabras: ['prevencion', 'proyeccion', 'escenario', 'temporada', 'accion', 'pmgrd', 'ley 1523', 'futuro'],
  componente: () => null,
});
