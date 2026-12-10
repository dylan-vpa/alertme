// Panel «Escenarios»: mover el presupuesto y ver al instante qué se financia y cuánto baja el riesgo (Prevención), y
// qué pasa si se aplica el plan en una zona o en todo el territorio (Prevención y Campo). El agente lo abre solo cuando
// se pregunta por presupuesto o proyección, con el mismo monto, criterio y zona.
//
// Panel «Casos por muestra»: subir una muestra nueva (un .zip o sus CSV), que se modela con su propio plan; si no trae
// mapa de amenazas, AlertMe propone zonas. Los casos se comparan lado a lado con la muestra del reto.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Layers, Loader2, Scale, Trash2, Upload } from 'lucide-react';
import { registrarPanel, type PropsPanel } from '@/lib/paneles';
import { AMENAZA, cop, n, pt } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { borrarCaso, leerCaso, leerEscenarios, listarCasos, subirCaso, type Caso, type DetalleCaso, type Escenarios } from '@/lib/escenarios';
import { Badge } from '../ui/badge';
import { Boton } from '../ui/boton';
import { BotonDescarga } from '../ui/boton-descarga';
import { Selector } from '../ui/selector';
import { BadgeMedida } from '../chat/Tarjetas';
import { BarraNiveles, Cifra, totalDe } from '../chat/TarjetasAgente';

const Envoltura = ({ children }: { children: ReactNode }) => (
  <div className="scroll-fino absolute inset-0 overflow-y-auto bg-background"><div className="mx-auto max-w-4xl p-4 @2xl:p-6">{children}</div></div>
);
const Fallo = ({ texto }: { texto: string }) => <p role="alert" className="mt-3 rounded-lg border border-critico/40 bg-critico/10 p-3 text-sm">{texto}</p>;
const CRITERIOS = [
  { valor: 'orden', texto: 'Orden del plan', ayuda: 'las zonas en el orden de prioridad del plan' },
  { valor: 'eficiencia', texto: 'Eficiencia', ayuda: 'más inmuebles críticos que bajan por cada peso' },
  { valor: 'vulnerables', texto: 'Vulnerables primero', ayuda: 'más niños, adultos mayores y personas con discapacidad' },
];
const millones = (x: number) => `${n(Math.round(x / 1e6))} millones`;

/* ---------------------------------------------------------------- curva monto → críticos */
function Curva({ curva, monto, alElegir }: { curva: NonNullable<Escenarios['curva']>; monto: number; alElegir: (m: number) => void }) {
  const W = 560, H = 150, P = { l: 34, r: 10, t: 10, b: 24 };
  const maxM = curva.at(-1)?.monto_cop || 1, maxC = Math.max(...curva.map((c) => c.criticos), 1);
  const x = (m: number) => P.l + (m / maxM) * (W - P.l - P.r);
  const y = (c: number) => P.t + (1 - c / maxC) * (H - P.t - P.b);
  const linea = curva.map((c, i) => `${i ? 'L' : 'M'}${x(c.monto_cop).toFixed(1)},${y(c.criticos).toFixed(1)}`).join(' ');
  const actual = curva.reduce((a, c) => (Math.abs(c.monto_cop - monto) < Math.abs(a.monto_cop - monto) ? c : a), curva[0]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Inmuebles críticos según el presupuesto: de ${curva[0].criticos} sin dinero a ${curva.at(-1)?.criticos} con el plan completo`}
      onClick={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; alElegir(Math.max(0, Math.min(maxM, ((px - P.l) / (W - P.l - P.r)) * maxM))); }}>
      {[0, 0.5, 1].map((f) => <g key={f}><line x1={P.l} x2={W - P.r} y1={y(maxC * f)} y2={y(maxC * f)} className="stroke-border" /><text x={P.l - 4} y={y(maxC * f) + 4} textAnchor="end" className="fill-muted-foreground text-[10px]">{Math.round(maxC * f)}</text></g>)}
      <text x={P.l} y={H - 6} className="fill-muted-foreground text-[10px]">$0</text>
      <text x={W - P.r} y={H - 6} textAnchor="end" className="fill-muted-foreground text-[10px]">{millones(maxM)} (plan completo)</text>
      <path d={linea} fill="none" className="stroke-critico" strokeWidth={2} />
      <line x1={x(monto)} x2={x(monto)} y1={P.t} y2={H - P.b} className="stroke-acento" strokeDasharray="3 3" />
      <circle cx={x(actual.monto_cop)} cy={y(actual.criticos)} r={4} className="fill-acento" />
    </svg>
  );
}

/* ---------------------------------------------------------------- Escenarios */
export function PanelEscenarios({ rol, params, alZona, abrirPanel, d }: PropsPanel) {
  const esPrevencion = rol === 'funcionario';
  const [caso, setCaso] = useState(String(params.caso ?? 'muestra'));
  const [zona, setZona] = useState(String(params.zona ?? ''));
  const [criterio, setCriterio] = useState(String(params.criterio ?? 'orden'));
  const [monto, setMonto] = useState<number>(Number(params.monto) || 0);
  const [e, setE] = useState<Escenarios | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [casos, setCasos] = useState<Caso[]>([]);
  // Si el agente vuelve a abrir el panel con otros valores, se toman.
  useEffect(() => { if (params.monto) setMonto(Number(params.monto)); if (params.criterio) setCriterio(String(params.criterio)); if (params.zona !== undefined) setZona(String(params.zona ?? '')); if (params.caso) setCaso(String(params.caso)); }, [params.monto, params.criterio, params.zona, params.caso]);
  useEffect(() => { if (esPrevencion) listarCasos(rol).then(setCasos, () => setCasos([])); }, [rol, esPrevencion]);
  const ultimo = useRef(0);
  useEffect(() => {
    const id = ++ultimo.current;
    setCargando(true);
    const t = setTimeout(() => {
      leerEscenarios(rol, { monto: esPrevencion ? monto || null : null, criterio, zona, caso })
        .then((r) => { if (id === ultimo.current) { setE(r); setError(null); if (esPrevencion && !monto) setMonto(Math.round(r.costo_plan_cop * 0.25 / 1e8) * 1e8); } })
        .catch((x: Error) => { if (id === ultimo.current) setError(x.message); })
        .finally(() => { if (id === ultimo.current) setCargando(false); });
    }, 180);
    return () => clearTimeout(t);
  }, [rol, monto, criterio, zona, caso, esPrevencion]);
  const elegirZona = (z: string) => { setZona(z); if (z && caso === 'muestra') alZona(z); };

  const p = e?.proyeccion;
  const s = e?.presupuesto;
  const total = p ? totalDe(p.antes) : 0;
  const tope = e?.costo_plan_cop ?? 0;
  const zonas = e?.zonas ?? d.plan.map((z) => ({ id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, costo_total_cop: z.costo_total_cop }));

  return (
    <Envoltura>
      <h1 className="text-xl font-semibold tracking-tight">Escenarios del plan</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        {esPrevencion
          ? 'Mueva el presupuesto y vea qué zonas se financian, cuántos inmuebles salen de riesgo crítico y qué pasa si se aplica el plan. Cada vivienda baja al nivel que el modelo calcula con su medida.'
          : 'Qué pasa si se aplica el plan en su zona: cuántas viviendas y personas salen de riesgo crítico y cómo baja el riesgo con cada medida.'}
      </p>

      <div className="mt-4 grid gap-3 @lg:grid-cols-3">
        {esPrevencion && casos.length > 1 && (
          <Selector etiqueta="Caso" valor={caso === 'muestra' ? '' : caso} alCambiar={(v) => { setCaso(v || 'muestra'); setZona(''); setMonto(0); }} todas="Muestra del reto"
            opciones={casos.filter((c) => !c.base).map((c) => ({ valor: c.id, texto: c.nombre }))} />
        )}
        <Selector etiqueta="Zona" valor={zona} alCambiar={elegirZona} todas="Todo el territorio"
          opciones={zonas.map((z) => ({ valor: z.id_zona, texto: `${z.id_zona} · ${z.nombre_zona}` }))} />
        {esPrevencion && <Selector etiqueta="Criterio para repartir" valor={criterio === 'orden' ? '' : criterio} alCambiar={(v) => setCriterio(v || 'orden')} todas="Orden del plan"
          opciones={CRITERIOS.slice(1).map((c) => ({ valor: c.valor, texto: c.texto }))} />}
      </div>

      {esPrevencion && tope > 0 && (
        <section className="mt-5 rounded-xl border p-4" aria-label="Presupuesto">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label htmlFor="monto-escenario" className="text-sm font-medium">Presupuesto disponible</label>
            <span className="text-2xl font-semibold tabular-nums">{cop(monto)}</span>
          </div>
          <input id="monto-escenario" type="range" min={0} max={tope} step={Math.max(1e8, Math.round(tope / 200 / 1e8) * 1e8)} value={Math.min(monto, tope)}
            onChange={(ev) => setMonto(Number(ev.target.value))} className="mt-3 w-full accent-[var(--color-acento,currentColor)]" aria-valuetext={millones(monto)} />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[0.1, 0.25, 0.5, 0.75, 1].map((f) => (
              <button key={f} type="button" onClick={() => setMonto(Math.round(tope * f / 1e8) * 1e8)}
                className={cn('rounded-full border px-2.5 py-1 text-xs hover:bg-muted', Math.abs(monto - Math.round(tope * f / 1e8) * 1e8) < 1e8 && 'border-acento bg-acento/10')}>
                {f === 1 ? 'Plan completo' : `${f * 100} %`} · {millones(Math.round(tope * f / 1e8) * 1e8)}
              </button>
            ))}
          </div>
          {e?.curva && <div className="mt-3"><p className="text-xs text-muted-foreground">Inmuebles en riesgo crítico según el presupuesto (toque la curva para elegir un monto)</p><Curva curva={e.curva} monto={monto} alElegir={(m) => setMonto(Math.round(m / 1e8) * 1e8)} /></div>}
        </section>
      )}

      {error && <Fallo texto={error} />}
      {!e && !error && <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Calculando…</p>}

      {s && (
        <section className={cn('mt-5 space-y-3 transition-opacity', cargando && 'opacity-60')} aria-live="polite">
          <h2 className="text-base font-semibold">Con {cop(s.monto_cop)} se financia el {s.cubre_pct} % del plan</h2>
          <div className="grid grid-cols-2 gap-2 @lg:grid-cols-4">
            <Cifra valor={`${n(s.antes.criticos)} → ${n(s.con_presupuesto.criticos)}`} texto="inmuebles críticos" tono="text-critico" />
            <Cifra valor={n(s.personas_que_salen_de_critico)} texto="personas salen de riesgo crítico" />
            <Cifra valor={n(s.vulnerables_que_salen_de_critico)} texto="niños, mayores y con discapacidad" />
            <Cifra valor={`${s.logro_de_la_meta_pct} %`} texto="de la meta del plan" />
          </div>
          <div className="space-y-2">
            <BarraNiveles c={s.antes} total={totalDe(s.antes)} etiqueta="Hoy" />
            <BarraNiveles c={s.con_presupuesto} total={totalDe(s.antes)} etiqueta={`Con ${millones(s.monto_cop)}`} />
            <BarraNiveles c={s.plan_completo} total={totalDe(s.antes)} etiqueta={`Plan completo (${millones(s.costo_plan_completo_cop)})`} />
          </div>
          {e?.comparacion && (
            <div className="overflow-hidden rounded-lg border">
              <p className="border-b bg-muted/40 px-3 py-1.5 text-xs font-medium">Mismo monto, otro criterio</p>
              {e.comparacion.map((c) => (
                <button key={c.criterio} type="button" onClick={() => setCriterio(c.criterio)}
                  className={cn('flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted', c.criterio === criterio && 'bg-acento/10 font-medium')}>
                  <span className="flex-1">{CRITERIOS.find((k) => k.valor === c.criterio)?.texto}<span className="block text-xs font-normal text-muted-foreground">{CRITERIOS.find((k) => k.valor === c.criterio)?.ayuda}</span></span>
                  <span className="tabular-nums">{n(c.criticos_que_bajan)} críticos</span>
                  <span className="w-32 text-right tabular-nums">{n(c.vulnerables_que_salen_de_critico)} vulnerables</span>
                </button>
              ))}
            </div>
          )}
          <div className="overflow-hidden rounded-lg border">
            <p className="border-b bg-muted/40 px-3 py-1.5 text-xs font-medium">Qué se financia, zona por zona</p>
            {s.zonas.map((z) => (
              <button key={z.id_zona} type="button" onClick={() => elegirZona(z.id_zona)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted">
                <Badge variant="outline">{z.id_zona}</Badge>
                <span className="min-w-0 flex-1 truncate">{z.nombre_zona}</span>
                <span className="w-24 shrink-0"><span className="block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full bg-acento" style={{ width: `${Math.min(100, z.cobertura_pct)}%` }} /></span></span>
                <span className="w-10 text-right tabular-nums">{z.cobertura_pct === 0 && z.asignado_cop > 0 ? '<1' : z.cobertura_pct} %</span>
                <span className="w-20 text-right tabular-nums">{n(z.criticos)} → {n(z.criticos_con_presupuesto)}</span>
              </button>
            ))}
          </div>
          <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">{s.supuestos.map((t) => <li key={t}>{t}</li>)}</ul>
        </section>
      )}

      {p && (
        <section className={cn('mt-6 space-y-3 transition-opacity', cargando && 'opacity-60')}>
          <h2 className="text-base font-semibold">
            Si se aplica {s ? 'lo que alcanza' : 'el plan'} · {p.alcance.territorio ? `las ${p.alcance.zonas} zonas` : `${p.alcance.nombre_zona} (${p.alcance.id_zona})`}
          </h2>
          <div className="grid grid-cols-1 gap-2 @lg:grid-cols-3">
            <Cifra valor={`${n(p.antes.criticos)} → ${n(p.despues.criticos)}`} texto="inmuebles críticos" tono="text-critico" />
            <Cifra valor={`${n(p.antes.personas_criticas)} → ${n(p.despues.personas_criticas)}`} texto="personas en riesgo crítico" />
            <Cifra valor={`${n(p.antes.vulnerables_criticos_total)} → ${n(p.despues.vulnerables_criticos_total)}`} texto="niños, mayores y con discapacidad" />
          </div>
          <div className="space-y-2">
            <BarraNiveles c={p.antes} total={total} etiqueta="Hoy" />
            <BarraNiveles c={p.despues} total={total} etiqueta="Después" />
          </div>
          <h3 className="text-sm font-medium">Cómo baja el riesgo con cada medida del plan (R = A × V × E)</h3>
          <ul className="space-y-1.5">
            {p.como_baja_el_riesgo.filter((m) => m.inmuebles).map((m) => (
              <li key={m.medida} className="flex items-start gap-2 text-sm">
                <BadgeMedida medida={m.medida} />
                <span><span className="font-medium">{n(m.inmuebles)} inmuebles · {m.componente}.</span> <span className="text-muted-foreground">{m.texto}</span></span>
              </li>
            ))}
          </ul>
          <p className="rounded-lg bg-muted/60 p-3 text-sm">
            <span className="font-medium">Por año:</span> {pt(p.por_anio.emergencias_esperadas)} emergencias esperadas{p.por_anio.probabilidad_pct != null ? ` (${p.por_anio.probabilidad_pct} % de probabilidad)` : ''}; personas afectadas {pt(p.por_anio.personas_afectadas_hoy)} hoy → unas {pt(p.por_anio.personas_afectadas_con_plan)} con el plan.
            <span className="mt-1 block text-xs text-muted-foreground">{p.por_anio.nota}</span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto text-sm text-muted-foreground">Costo: {cop(p.costo_cop)}</span>
            {caso === 'muestra' && <BotonDescarga ruta={zona ? `/api/documentos/plan/${zona}` : '/api/documentos/plan'} rol={rol} nombre={zona ? `plan-${zona}` : 'plan-de-prevencion-territorial'}>PDF del plan</BotonDescarga>}
            {esPrevencion && <Boton tam="sm" onClick={() => abrirPanel('casos')}><Layers className="size-4" /> Casos por muestra</Boton>}
          </div>
        </section>
      )}
    </Envoltura>
  );
}

/* ---------------------------------------------------------------- Casos por muestra */
const COLOR_AMENAZA: Record<string, string> = { inundacion: '#3b82f6', deslizamiento: '#b45309', incendio_forestal: '#dc2626' };
/** Contorno de las zonas de un caso (sin mapa base): para ver de un vistazo dónde quedaron las zonas propuestas. */
function MapaZonas({ fc }: { fc: GeoJSON.FeatureCollection }) {
  const anillos = fc.features.flatMap((f) => (f.geometry?.type === 'Polygon' ? [{ p: f.properties ?? {}, a: (f.geometry as GeoJSON.Polygon).coordinates[0] }] : []));
  if (!anillos.length) return null;
  const xs = anillos.flatMap((r) => r.a.map((c) => c[0])), ys = anillos.flatMap((r) => r.a.map((c) => c[1]));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const W = 560, H = Math.max(160, Math.min(320, W * ((y1 - y0) / ((x1 - x0) * Math.cos(((y0 + y1) / 2) * Math.PI / 180) || 1)))), m = 12;
  const k = Math.min((W - 2 * m) / ((x1 - x0) || 1e-6), (H - 2 * m) / ((y1 - y0) || 1e-6));
  const px = (c: number[]) => `${(m + (c[0] - x0) * k).toFixed(1)},${(H - m - (c[1] - y0) * k).toFixed(1)}`;
  return (
    <figure className="rounded-lg border p-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Contorno de las ${anillos.length} zonas del caso`}>
        {anillos.map((r, i) => (
          <g key={i}>
            <polygon points={r.a.map(px).join(' ')} fill={COLOR_AMENAZA[String(r.p.tipo_amenaza)] ?? '#888'} fillOpacity={r.p.nivel_amenaza === 'alta' ? 0.35 : 0.18} stroke={COLOR_AMENAZA[String(r.p.tipo_amenaza)] ?? '#888'} strokeDasharray={r.p.propuesta ? '4 3' : undefined} />
            {r.p.nivel_amenaza !== 'alta' && <text x={Number(px(r.a[0]).split(',')[0])} y={Number(px(r.a[0]).split(',')[1]) - 3} className="fill-foreground text-[9px]">{String(r.p.id_zona)}</text>}
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
        {Object.entries(COLOR_AMENAZA).map(([k2, c]) => <span key={k2} className="flex items-center gap-1"><span className="size-2.5 rounded-sm" style={{ background: c }} />{AMENAZA[k2] ?? k2}</span>)}
        <span>Línea punteada: zona propuesta por AlertMe</span>
      </figcaption>
    </figure>
  );
}

const FILAS: { k: string; texto: string; f: (c: Caso) => string }[] = [
  { k: 'inm', texto: 'Inmuebles', f: (c) => n(c.resumen.inmuebles) },
  { k: 'per', texto: 'Personas', f: (c) => n(c.resumen.personas) },
  { k: 'zon', texto: 'Zonas (propuestas)', f: (c) => `${n(c.resumen.zonas)}${c.resumen.zonas_propuestas ? ` (${n(c.resumen.zonas_propuestas)})` : ''}` },
  { k: 'cri', texto: 'Críticos: hoy → con el plan', f: (c) => `${n(c.resumen.criticos_antes)} → ${n(c.resumen.criticos_despues)}` },
  { k: 'pcr', texto: 'Personas en riesgo crítico', f: (c) => `${n(c.resumen.personas_criticas_antes)} → ${n(c.resumen.personas_criticas_despues)}` },
  { k: 'vul', texto: 'Vulnerables en riesgo crítico', f: (c) => `${n(c.resumen.vulnerables_criticos_antes)} → ${n(c.resumen.vulnerables_criticos_despues)}` },
  { k: 'reu', texto: 'Reubicar · mitigar', f: (c) => `${n(c.resumen.reubicar)} · ${n(c.resumen.mitigar)}` },
  { k: 'cos', texto: 'Costo del plan', f: (c) => millones(c.resumen.costo_total_cop) },
  { k: 'con', texto: 'Confiabilidad de los datos', f: (c) => (c.resumen.confiabilidad_pct == null ? '—' : `${pt(c.resumen.confiabilidad_pct)} %`) },
  { k: 'pri', texto: 'Primera zona del plan', f: (c) => c.resumen.primera_zona ? `${c.resumen.primera_zona.id_zona} · ${c.resumen.primera_zona.nombre_zona}` : '—' },
];

export function PanelCasos({ rol, abrirPanel, preguntar }: PropsPanel) {
  const [casos, setCasos] = useState<Caso[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [archivos, setArchivos] = useState<File[]>([]);
  const [subiendo, setSubiendo] = useState(false);
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [detalle, setDetalle] = useState<DetalleCaso | null>(null);
  const cargar = useCallback(() => listarCasos(rol).then((cs) => { setCasos(cs); setElegidos((e) => (e.length ? e.filter((id) => cs.some((c) => c.id === id)) : cs.slice(0, 2).map((c) => c.id))); }, (e: Error) => setError(e.message)), [rol]);
  useEffect(() => { cargar(); }, [cargar]);

  const subir = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!archivos.length) return;
    setSubiendo(true); setError(null);
    try {
      const c = await subirCaso(rol, nombre || archivos[0].name.replace(/\.[^.]+$/, ''), archivos);
      setNombre(''); setArchivos([]);
      await cargar();
      setElegidos(['muestra', c.id]);
      setDetalle(await leerCaso(rol, c.id));
    } catch (e) { setError((e as Error).message); } finally { setSubiendo(false); }
  };
  const quitar = async (id: string) => {
    if (!window.confirm('¿Borrar este caso? Se borran sus archivos y su plan; la muestra del reto no se toca.')) return;
    try { await borrarCaso(rol, id); if (detalle?.caso.id === id) setDetalle(null); await cargar(); } catch (e) { setError((e as Error).message); }
  };
  const comparados = useMemo(() => (casos ?? []).filter((c) => elegidos.includes(c.id)), [casos, elegidos]);
  const columnas = comparados.length ? comparados : (casos ?? []).slice(0, 4);

  return (
    <Envoltura>
      <h1 className="text-xl font-semibold tracking-tight">Casos por muestra</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        Cada muestra nueva se guarda como un caso aparte, con sus propias zonas y su propio plan: AlertMe la valida, calcula el riesgo de cada vivienda,
        decide las medidas, las costea y las prioriza. Si la muestra no trae el mapa de amenazas, propone zonas agrupando las viviendas cercanas del mismo tipo de amenaza.
      </p>

      <form onSubmit={subir} className="mt-4 rounded-xl border p-4">
        <h2 className="text-sm font-semibold">Subir una muestra</h2>
        <p className="mt-1 text-xs text-muted-foreground">Un .zip o los archivos sueltos con el formato del reto. Solo <code>inmuebles.csv</code> es obligatorio; si faltan costos, estaciones, lluvia o eventos se usan los de la muestra del reto como referencia.</p>
        <div className="mt-3 grid gap-3 @lg:grid-cols-[1fr_1.4fr_auto] @lg:items-end">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Nombre del caso
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Soledad 2027" className="h-10 rounded-md border bg-background px-3 text-sm text-foreground" maxLength={80} />
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">Archivos
            <input type="file" multiple accept=".zip,.csv,.geojson,.json" onChange={(e) => setArchivos([...(e.target.files ?? [])])} className="h-10 rounded-md border bg-background px-2 py-1.5 text-sm text-foreground file:mr-2 file:rounded file:border-0 file:bg-muted file:px-2 file:py-1" />
          </label>
          <Boton variante="primario" type="submit" disabled={!archivos.length || subiendo}>
            {subiendo ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} {subiendo ? 'Modelando…' : 'Crear caso'}
          </Boton>
        </div>
      </form>
      {error && <Fallo texto={error} />}

      {casos && (
        <section className="mt-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Scale className="size-4" /> Comparar</h2>
          <p className="text-xs text-muted-foreground">Marque en la lista de abajo hasta 4 casos para compararlos.</p>
          <div className="mt-2 overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left text-xs">
                  <th className="p-2 font-medium">Caso</th>
                  {columnas.map((c) => <th key={c.id} className="min-w-40 p-2 align-top font-medium">{c.nombre}{c.base && <Badge variant="outline" className="ml-1">base</Badge>}</th>)}
                </tr>
              </thead>
              <tbody>
                {FILAS.map((f) => (
                  <tr key={f.k} className="border-b last:border-0">
                    <td className="p-2 text-xs text-muted-foreground">{f.texto}</td>
                    {columnas.map((c) => <td key={c.id} className="p-2 tabular-nums">{f.f(c)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className="mt-5 text-sm font-semibold">Casos guardados</h2>
          <ul className="mt-2 divide-y rounded-lg border">
            {casos.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 p-2 text-sm">
                <input type="checkbox" aria-label={`Comparar ${c.nombre}`} checked={elegidos.includes(c.id)} onChange={(e) => setElegidos((x) => (e.target.checked ? [...x, c.id].slice(-4) : x.filter((i) => i !== c.id)))} />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{c.nombre}</span>
                  <span className="block text-xs text-muted-foreground">
                    {c.base ? 'Muestra del reto (activa en la app)' : `Creado ${new Date(c.creado ?? '').toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' })}`} · {n(c.resumen.zonas)} zonas{c.resumen.zonas_propuestas ? `, ${n(c.resumen.zonas_propuestas)} propuestas` : ''}
                  </span>
                </span>
                <Boton tam="sm" onClick={async () => setDetalle(await leerCaso(rol, c.id))}>Ver su plan</Boton>
                <Boton tam="sm" onClick={() => abrirPanel('escenarios', { caso: c.id })}>Escenarios</Boton>
                {!c.base && <Boton tam="sm" variante="fantasma" aria-label={`Borrar ${c.nombre}`} onClick={() => quitar(c.id)}><Trash2 className="size-4" /></Boton>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {detalle && (
        <section className="mt-5 space-y-3" aria-live="polite">
          <h2 className="text-base font-semibold">Plan de «{detalle.caso.nombre}»</h2>
          {!!detalle.caso.advertencias?.length && (
            <ul className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">{detalle.caso.advertencias.map((a) => <li key={a}>{a}</li>)}</ul>
          )}
          <MapaZonas fc={detalle.zonas} />
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-xs">
              <thead><tr className="border-b bg-muted/40 text-left"><th className="p-2">Orden</th><th className="p-2">Zona</th><th className="p-2">Amenaza</th><th className="p-2">Medida</th><th className="p-2 text-right">Inmuebles</th><th className="p-2 text-right">Críticos</th><th className="p-2 text-right">Costo</th></tr></thead>
              <tbody>
                {detalle.plan.map((z) => (
                  <tr key={z.id_zona} className="border-b last:border-0">
                    <td className="p-2 tabular-nums">{z.orden}</td>
                    <td className="p-2"><span className="font-medium">{z.id_zona}</span> {z.nombre_zona}{z.propuesta && <Badge variant="outline" className="ml-1">propuesta</Badge>}</td>
                    <td className="p-2">{AMENAZA[z.tipo_amenaza] ?? z.tipo_amenaza}</td>
                    <td className="p-2"><BadgeMedida medida={z.medida_principal} /></td>
                    <td className="p-2 text-right tabular-nums">{n(z.inmuebles)}</td>
                    <td className="p-2 text-right tabular-nums">{n(z.criticos)} → {n(z.criticos_post)}</td>
                    <td className="p-2 text-right tabular-nums">{millones(z.costo_total_cop)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {detalle.caso.base && <Boton tam="sm" onClick={() => preguntar('/proyeccion')}>Preguntar al asistente por la proyección</Boton>}
        </section>
      )}
    </Envoltura>
  );
}

registrarPanel({
  id: 'escenarios', titulo: 'Escenarios del plan', icono: Scale, orden: 3.5, roles: ['funcionario', 'campo'], secundario: true,
  descripcion: 'Presupuesto y qué pasa si se aplica el plan: antes y después, por zona o en todo el territorio',
  palabras: ['presupuesto', 'proyeccion', 'escenario', 'simulador', 'que pasa si', 'costo', 'millones', 'antes y despues', 'impacto'],
  componente: PanelEscenarios,
});
registrarPanel({
  id: 'casos', titulo: 'Casos por muestra', icono: Layers, orden: 3.6, roles: ['funcionario'], secundario: true, tamano: 'amplio',
  descripcion: 'Subir una muestra nueva, ver su plan (con zonas propuestas si no trae mapa) y compararla con otras',
  palabras: ['muestra', 'caso', 'subir', 'cargar', 'comparar', 'zip', 'csv', 'zonas propuestas', 'nuevo territorio'],
  componente: PanelCasos,
});
