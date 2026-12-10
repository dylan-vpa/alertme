// Editor visual de un flujo: un lienzo con nodos y ramas (LienzoFlujo) o, si se prefiere, un riel vertical de tarjetas
// (cuándo → condiciones → pasos → a quién → mensajes).
// Cada tarjeta se edita en un panel lateral. Los cambios quedan en borrador hasta «Guardar cambios».
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, BellRing, Calculator, CheckCircle2, ClipboardPenLine, Eye, Filter, History, ListOrdered, Loader2, Lock,
  List, MessageSquareText, Play, RotateCcw, Save, Send, ShieldCheck, SlidersHorizontal, Users, Waypoints, Zap,
} from 'lucide-react';
import type { Rol, ZonaPlan } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../ui/sheet';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import type { CanalFlujo, Catalogo, Flujo, ListaFlujos, Paso, ResultadoPrueba as TResultado, TipoPaso, Version } from './tipos';
import { AMENAZA_TXT, ErrorFlujo, NIVEL_TXT, apiAgente, dec, fechaCorta } from './api';
import { EditorPlantilla, ICONO_CANAL } from './Plantillas';
import { ResultadoPrueba } from './ResultadoPrueba';
import { LienzoFlujo, type BloqueLienzo } from './LienzoFlujo';

const LLAVE_VISTA = 'tp:vista-flujo';

type Seccion = { tipo: 'disparador' } | { tipo: 'condiciones' } | { tipo: 'paso'; paso: TipoPaso } | { tipo: 'destinatarios' } | { tipo: 'plantillas' };
const ICONO_PASO: Record<TipoPaso, typeof Zap> = {
  calcular_riesgo: Calculator, filtrar_zonas: Filter, priorizar_viviendas: ListOrdered, redactar: ClipboardPenLine, aprobacion: ShieldCheck, enviar: Send,
};
const campo = 'h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30';
const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));

/* ------------------------------------------------------------------ piezas */
function Opcion({ name, checked, onChange, titulo, detalle, tipo = 'radio' }: {
  name: string; checked: boolean; onChange: (v: boolean) => void; titulo: string; detalle?: string; tipo?: 'radio' | 'checkbox';
}) {
  return (
    <label className={cn('flex cursor-pointer gap-2.5 rounded-xl border p-3 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
      checked ? 'border-acento bg-acento/5' : 'hover:bg-muted/50')}>
      <input type={tipo} name={name} checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-4 accent-[var(--acento)]" />
      <span className="grid gap-0.5"><span className="font-medium">{titulo}</span>{detalle && <span className="text-xs text-muted-foreground">{detalle}</span>}</span>
    </label>
  );
}

function Chips({ legend, opciones, valor, alCambiar }: { legend: string; opciones: [string, string][]; valor: string[]; alCambiar: (v: string[]) => void }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {opciones.map(([k, t]) => {
          const on = valor.includes(k);
          return (
            <label key={k} className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring', on ? 'border-acento bg-acento/10 text-foreground' : 'text-muted-foreground hover:bg-muted/50')}>
              <input type="checkbox" className="sr-only" checked={on} onChange={() => alCambiar(on ? valor.filter((x) => x !== k) : [...valor, k])} />
              {on && <CheckCircle2 className="size-3.5 text-acento" aria-hidden />}{t}
            </label>
          );
        })}
      </div>
      {!valor.length && <p className="text-xs text-red-700 dark:text-red-400">Elija al menos uno.</p>}
    </fieldset>
  );
}

/** Una tarjeta del riel. El círculo sobre la línea dice qué es; el texto, qué hace con lo configurado hoy. */
function Nodo({ Icono, titulo, resumen, apagado, candado, alAbrir, etiqueta, destacado, ultimo }: {
  Icono: typeof Zap; titulo: string; resumen: React.ReactNode; apagado?: boolean; candado?: string; alAbrir: () => void; etiqueta: string; destacado?: boolean; ultimo?: boolean;
}) {
  return (
    <li className="relative grid grid-cols-[2.5rem_minmax(0,1fr)] gap-3 pb-3 last:pb-0">
      {!ultimo && <span aria-hidden className="absolute top-10 bottom-0 left-5 w-px -translate-x-1/2 bg-border" />}
      <span aria-hidden className={cn('relative z-10 flex size-10 items-center justify-center rounded-full border-2 bg-background',
        destacado ? 'border-amber-600 text-amber-700 dark:text-amber-400' : apagado ? 'border-dashed border-border text-muted-foreground' : 'border-acento text-acento')}>
        <Icono className="size-[1.125rem]" />
      </span>
      <button type="button" onClick={alAbrir} aria-label={`${etiqueta}: ${titulo}. Editar`}
        className={cn('group rounded-2xl border bg-card p-3.5 text-left shadow-xs transition-colors hover:border-acento/50 focus-visible:ring-2 focus-visible:ring-ring',
          destacado && 'border-amber-600/40 bg-amber-50/60 dark:bg-amber-950/20', apagado && 'bg-muted/30')}>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={cn('text-[0.9375rem] font-semibold', apagado && 'text-muted-foreground line-through decoration-1')}>{titulo}</span>
          {apagado && <span className="rounded-full border px-2 py-0.5 text-[0.6875rem] text-muted-foreground">Se salta</span>}
          {candado && <span className="inline-flex items-center gap-1 rounded-full border border-amber-600/40 px-2 py-0.5 text-[0.6875rem] font-medium text-amber-800 dark:text-amber-300"><Lock className="size-3" aria-hidden />{candado}</span>}
          <span className="ml-auto text-xs text-muted-foreground group-hover:text-acento">Editar</span>
        </span>
        <span className="mt-1 block text-sm text-muted-foreground">{resumen}</span>
      </button>
    </li>
  );
}

/* ------------------------------------------------------------------ editor */
export function EditorFlujo({ rol, id, lista, plan, alGuardar, alEjecutar }: {
  rol: Rol; id: string; lista: ListaFlujos; plan: ZonaPlan[]; alGuardar: () => void; alEjecutar: () => void;
}) {
  const cat: Catalogo = lista.catalogo;
  const [guardado, setGuardado] = useState<Flujo | null>(null);
  const [f, setF] = useState<Flujo | null>(null);
  const [abierta, setAbiertaEstado] = useState<Seccion | null>(null);
  // El editor lateral se abre desde una tarjeta, un bloque del lienzo o un menú: al cerrarlo, el foco vuelve allí.
  const origenFoco = useRef<HTMLElement | null>(null);
  const setAbierta = (s: Seccion | null) => {
    if (s && !abierta) origenFoco.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    setAbiertaEstado(s);
  };
  const [errores, setErrores] = useState<string[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [prueba, setPrueba] = useState<{ cargando: boolean; r?: TResultado; error?: string } | null>(null);
  const [historial, setHistorial] = useState<Version[] | null>(null);
  const [verHistorial, setVerHistorial] = useState(false);
  const [restaurar, setRestaurar] = useState<Version | null>(null);
  const [canalPl, setCanalPl] = useState<CanalFlujo | null>(null);
  const [confirmarEjecutar, setConfirmarEjecutar] = useState(false);
  const [ejecutando, setEjecutando] = useState(false);
  const [vista, setVista] = useState<'lienzo' | 'lista'>(() => { try { return localStorage.getItem(LLAVE_VISTA) === 'lista' ? 'lista' : 'lienzo'; } catch { return 'lienzo'; } });
  const cambiarVista = (v: 'lienzo' | 'lista') => { setVista(v); try { localStorage.setItem(LLAVE_VISTA, v); } catch { /* sin almacenamiento */ } };
  const hogaresF = f?.tipo === 'aviso_hogares';
  const bloqueado = useCallback((t: TipoPaso) => t === 'aprobacion' && hogaresF, [hogaresF]);

  useEffect(() => {
    let vivo = true;
    setF(null); setGuardado(null); setErrores([]); setAviso(null); setAbierta(null);
    apiAgente.flujo(rol, id).then((x) => { if (vivo) { setGuardado(x); setF(structuredClone(x)); } }).catch((e) => vivo && setErrores([mensaje(e)]));
    return () => { vivo = false; };
  }, [rol, id]);

  const sucio = useMemo(() => !!f && !!guardado && JSON.stringify(f) !== JSON.stringify(guardado), [f, guardado]);
  const hogares = f?.tipo === 'aviso_hogares';
  const ejemplo = lista.ejemplo ? { ...(hogares ? lista.ejemplo.hogares : lista.ejemplo.interno) } : null;

  if (!f || !guardado) {
    return errores.length
      ? <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{errores[0]}</p>
      : <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground" aria-busy="true"><Loader2 className="size-4 animate-spin" aria-hidden /> Cargando el flujo…</div>;
  }

  const set = (cambio: Partial<Flujo>) => setF({ ...f, ...cambio });
  const setCond = (c: Partial<Flujo['condiciones']>) => set({ condiciones: { ...f.condiciones, ...c } });
  const setPaso = (tipo: TipoPaso, p: Partial<Paso>) => set({ pasos: f.pasos.map((x) => (x.tipo === tipo ? { ...x, ...p, config: { ...x.config, ...p.config } } : x)) });

  const quitarPaso = (t: TipoPaso) => { set({ pasos: f.pasos.filter((x) => x.tipo !== t) }); if (abierta?.tipo === 'paso' && abierta.paso === t) setAbierta(null); };
  const agregarPaso = (t: TipoPaso) => {
    const orden = cat.orden_pasos;
    const nuevo: Paso = { tipo: t, activo: true, config: t === 'priorizar_viviendas' ? { orden: Object.keys(cat.ordenes)[0], motivos: [] } : t === 'redactar' ? { usar_ia: false } : {} };
    set({ pasos: [...f.pasos, nuevo].sort((a, b) => orden.indexOf(a.tipo) - orden.indexOf(b.tipo)) });
    setAbierta({ tipo: 'paso', paso: t });
  };

  const guardar = async () => {
    setGuardando(true); setErrores([]); setAviso(null);
    try {
      const r = await apiAgente.guardar(rol, f);
      setGuardado(r.flujo); setF(structuredClone(r.flujo));
      setAviso(r.cambios.length ? `Guardado como versión ${r.flujo.version}: ${r.cambios.join('; ')}.` : 'No había cambios para guardar.');
      alGuardar();
    } catch (e) {
      setErrores(e instanceof ErrorFlujo && e.errores.length ? e.errores : [mensaje(e)]);
    } finally { setGuardando(false); }
  };
  const verPrevia = async () => {
    setPrueba({ cargando: true });
    try { setPrueba({ cargando: false, r: await apiAgente.vistaPrevia(rol, f) }); }
    catch (e) { setPrueba({ cargando: false, error: e instanceof ErrorFlujo && e.errores.length ? e.errores.join(' ') : mensaje(e) }); }
  };
  const ejecutar = async () => {
    setEjecutando(true); setErrores([]); setAviso(null);
    try {
      const r = await apiAgente.ejecutar(rol, f.id);
      if (!r.creada) setAviso(`No se preparó ningún aviso: ${r.motivo}`);
      else if (r.ejecucion.estado === 'esperando_aprobacion') setAviso(`Aviso preparado para ${r.ejecucion.zonas.length === 1 ? '1 zona' : `${r.ejecucion.zonas.length} zonas`}. Quedó en la bandeja esperando aprobación; nadie lo ha recibido todavía.`);
      else setAviso(`Flujo ejecutado: ${Object.entries(r.ejecucion.resumen ?? {}).map(([k, v]) => `${v} ${({ enviado: 'enviados', publicado: 'publicados en la app', no_enviado: 'sin enviar', error: 'con error' } as Record<string, string>)[k] ?? k}`).join(', ') || 'sin destinatarios'}.`);
      alEjecutar();
    } catch (e) { setErrores([mensaje(e)]); }
    finally { setEjecutando(false); setConfirmarEjecutar(false); }
  };
  const abrirHistorial = async () => {
    setVerHistorial(true); setHistorial(null);
    try { setHistorial((await apiAgente.historial(rol, f.id)).versiones); } catch (e) { setErrores([mensaje(e)]); setVerHistorial(false); }
  };
  const confirmarRestaurar = async () => {
    if (!restaurar) return;
    try {
      const r = await apiAgente.restaurar(rol, f.id, restaurar.version);
      setGuardado(r.flujo); setF(structuredClone(r.flujo));
      setAviso(`Se restauró la versión ${restaurar.version}. Quedó guardada como versión ${r.flujo.version}.`);
      setRestaurar(null); setVerHistorial(false); alGuardar();
    } catch (e) { setErrores(e instanceof ErrorFlujo && e.errores.length ? e.errores : [mensaje(e)]); setRestaurar(null); }
  };

  /* ---------- resúmenes de cada tarjeta ---------- */
  const u = f.condiciones.umbral;
  const umbralTxt = u.modo === 'global' ? `umbral único de ${dec(u.global_mm_h)} mm/h` : u.modo === 'por_zona'
    ? `umbral de cada zona${Object.keys(u.por_zona).length ? ` (${Object.keys(u.por_zona).length} ajustados)` : ' (los del plan)'}` : 'sin umbral de lluvia';
  const resumenPaso = (p: Paso) => {
    if (p.tipo === 'priorizar_viviendas') return `${cat.ordenes[p.config.orden ?? 'puntaje']}${p.config.motivos?.length ? `; solo ${p.config.motivos.map((m) => cat.motivos_visita[m].toLowerCase()).join(' o ')}` : ''}.`;
    if (p.tipo === 'redactar') return p.config.usar_ia ? 'Lo redacta el modelo local con las cifras del modelo; si tarda, usa la plantilla.' : 'Usa la plantilla de cada canal tal cual.';
    if (p.tipo === 'aprobacion') return hogares ? 'Nadie recibe nada hasta que una persona de Prevención lo aprueba.' : 'Una persona de Prevención revisa antes de que se publique.';
    if (p.tipo === 'enviar') return f.canales.map((k) => cat.canales[k].nombre).join(', ');
    return cat.pasos[p.tipo].descripcion;
  };
  const destTxt = hogares ? 'Hogares de las zonas elegidas que aceptaron notificaciones (Ley 1581 de 2012).' : f.destinatarios.internos.map((r) => cat.roles_internos[r]).join(' y ') || 'Nadie todavía';

  const condTxt = `${umbralTxt[0].toUpperCase()}${umbralTxt.slice(1)}; niveles ${f.condiciones.niveles.map((k) => NIVEL_TXT[k].toLowerCase()).join(', ') || '—'}; ${f.condiciones.amenazas.map((k) => AMENAZA_TXT[k].toLowerCase()).join(', ') || '—'}${f.condiciones.probabilidad_min_pct != null ? `; probabilidad desde ${f.condiciones.probabilidad_min_pct} %` : ''}.`;
  const bloques: BloqueLienzo[] = [
    { id: 'inicio', etiqueta: 'Inicio', Icono: Zap, titulo: cat.disparadores[f.disparador.tipo].nombre,
      resumen: f.disparador.tipo === 'horario' ? `Todos los días a las ${f.disparador.hora}.` : cat.disparadores[f.disparador.tipo].descripcion, alAbrir: () => setAbierta({ tipo: 'disparador' }) },
    { id: 'condiciones', etiqueta: 'Condiciones', Icono: SlidersHorizontal, titulo: 'Condiciones', resumen: condTxt, alAbrir: () => setAbierta({ tipo: 'condiciones' }) },
    ...f.pasos.map((p, i): BloqueLienzo => ({
      id: `paso-${p.tipo}`, etiqueta: `Paso ${i + 1}`, Icono: ICONO_PASO[p.tipo], titulo: cat.pasos[p.tipo].nombre, resumen: resumenPaso(p), paso: p.tipo,
      apagado: !p.activo, destacado: p.tipo === 'aprobacion' && p.activo, candado: p.tipo === 'aprobacion' && hogares ? 'Obligatorio' : undefined,
      alAbrir: () => setAbierta({ tipo: 'paso', paso: p.tipo }),
    })),
    { id: 'destinatarios', etiqueta: 'Destino', Icono: hogares ? BellRing : Users, titulo: 'A quién le llega', resumen: destTxt, alAbrir: () => setAbierta({ tipo: 'destinatarios' }) },
    { id: 'mensajes', etiqueta: 'Mensajes', Icono: MessageSquareText, titulo: 'Mensajes', resumen: `Plantilla para ${f.canales.map((k) => cat.canales[k].nombre).join(', ')}.`, alAbrir: () => setAbierta({ tipo: 'plantillas' }) },
  ];

  /* ---------- panel lateral ---------- */
  const tituloSeccion = !abierta ? '' : abierta.tipo === 'disparador' ? 'Cuándo se revisa' : abierta.tipo === 'condiciones' ? 'Condiciones' : abierta.tipo === 'paso' ? cat.pasos[abierta.paso].nombre : abierta.tipo === 'destinatarios' ? 'A quién le llega' : 'Mensajes';
  const panel = () => {
    if (!abierta) return null;
    if (abierta.tipo === 'disparador') return (
      <fieldset className="grid gap-2">
        <legend className="sr-only">Disparador</legend>
        {(Object.keys(cat.disparadores) as (keyof Catalogo['disparadores'])[]).map((k) => (
          <Opcion key={k} name="disparador" checked={f.disparador.tipo === k} onChange={() => set({ disparador: { tipo: k, hora: k === 'horario' ? f.disparador.hora ?? '06:00' : null } })}
            titulo={cat.disparadores[k].nombre} detalle={cat.disparadores[k].descripcion} />
        ))}
        {f.disparador.tipo === 'horario' && (
          <label className="mt-2 grid gap-1 text-sm font-medium">Hora (todos los días)
            <input type="time" className={campo} value={f.disparador.hora ?? ''} onChange={(e) => set({ disparador: { tipo: 'horario', hora: e.target.value } })} />
          </label>
        )}
        {f.disparador.tipo === 'pronostico' && <p className="text-xs text-muted-foreground">Usa el pronóstico de Open-Meteo para cada zona: el máximo de lluvia por hora de las próximas 24 horas.</p>}
        {f.disparador.tipo === 'lluvia_observada' && <p className="text-xs text-muted-foreground">Usa la lluvia de la hora actual en cada zona según Open-Meteo.</p>}
        {f.disparador.tipo !== 'manual' && <p className="text-xs text-muted-foreground">El servidor revisa los flujos activos cada 15 minutos. Ningún aviso a hogares sale sin aprobación.</p>}
      </fieldset>
    );
    if (abierta.tipo === 'condiciones') return (
      <div className="grid gap-5">
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">Umbral de lluvia</legend>
          <Opcion name="umbral" checked={u.modo === 'por_zona'} onChange={() => setCond({ umbral: { modo: 'por_zona', global_mm_h: null, por_zona: u.por_zona } })} titulo="El de cada zona" detalle="Usa el umbral del plan de cada zona; puede ajustar el de alguna." />
          <Opcion name="umbral" checked={u.modo === 'global'} onChange={() => setCond({ umbral: { modo: 'global', global_mm_h: u.global_mm_h ?? 25, por_zona: {} } })} titulo="Uno solo para todas" detalle="El mismo umbral en todas las zonas que tienen alerta por lluvia." />
          <Opcion name="umbral" checked={u.modo === 'ninguno'} onChange={() => setCond({ umbral: { modo: 'ninguno', global_mm_h: null, por_zona: {} } })} titulo="Sin umbral" detalle="El flujo no depende de la lluvia." />
        </fieldset>
        {u.modo === 'global' && (
          <label className="grid gap-1 text-sm font-medium">Milímetros por hora
            <input type="number" min={1} max={300} step={1} className={campo} value={u.global_mm_h ?? ''} onChange={(e) => setCond({ umbral: { ...u, global_mm_h: e.target.value === '' ? null : Number(e.target.value) } })} />
          </label>
        )}
        {u.modo === 'por_zona' && (
          <div className="overflow-hidden rounded-xl border">
            <table className="w-full text-sm">
              <caption className="sr-only">Umbral por zona</caption>
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th scope="col" className="px-3 py-2 font-medium">Zona</th><th scope="col" className="px-3 py-2 font-medium">Plan</th><th scope="col" className="px-3 py-2 font-medium">Ajuste (mm/h)</th></tr></thead>
              <tbody className="divide-y">
                {plan.filter((z) => z.umbral_lluvia_mm_h != null && String(z.umbral_lluvia_mm_h) !== '').map((z) => (
                  <tr key={z.id_zona}>
                    <th scope="row" className="px-3 py-1.5 text-left font-normal"><span className="block truncate">{z.nombre_zona}</span><span className="text-xs text-muted-foreground">{z.id_zona}</span></th>
                    <td className="px-3 py-1.5 tabular-nums">{dec(Number(z.umbral_lluvia_mm_h))}</td>
                    <td className="px-3 py-1.5">
                      <input type="number" min={1} max={300} aria-label={`Ajuste del umbral para ${z.nombre_zona}`} placeholder="Igual" className={cn(campo, 'h-8 w-24')}
                        value={u.por_zona[z.id_zona] ?? ''} onChange={(e) => {
                          const pz = { ...u.por_zona };
                          if (e.target.value === '') delete pz[z.id_zona]; else pz[z.id_zona] = Number(e.target.value);
                          setCond({ umbral: { ...u, por_zona: pz } });
                        }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {f.disparador.tipo === 'pronostico' && (
          <label className="grid gap-1 text-sm font-medium">Probabilidad mínima del pronóstico (%)
            <input type="number" min={0} max={100} className={campo} placeholder="Sin mínimo" value={f.condiciones.probabilidad_min_pct ?? ''} onChange={(e) => setCond({ probabilidad_min_pct: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
        )}
        <Chips legend="Niveles de riesgo de las viviendas" opciones={cat.niveles.map((k) => [k, NIVEL_TXT[k]])} valor={f.condiciones.niveles} alCambiar={(v) => setCond({ niveles: v })} />
        <Chips legend="Tipos de amenaza" opciones={cat.amenazas.map((k) => [k, AMENAZA_TXT[k]])} valor={f.condiciones.amenazas} alCambiar={(v) => setCond({ amenazas: v })} />
      </div>
    );
    if (abierta.tipo === 'paso') {
      const p = f.pasos.find((x) => x.tipo === abierta.paso)!;
      const bloqueado = p.tipo === 'aprobacion' && hogares;
      return (
        <div className="grid gap-5">
          <p className="text-sm text-muted-foreground">{cat.pasos[p.tipo].descripcion}</p>
          <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
            <label htmlFor="paso-activo" className="grid gap-0.5 text-sm"><span className="font-medium">Paso activo</span><span className="text-xs text-muted-foreground">{bloqueado ? 'Obligatorio en los avisos a hogares: no se puede apagar.' : 'Si lo apaga, el flujo se lo salta.'}</span></label>
            <Switch id="paso-activo" checked={p.activo} disabled={bloqueado} onCheckedChange={(v) => setPaso(p.tipo, { activo: v })} />
          </div>
          {p.tipo === 'priorizar_viviendas' && (
            <>
              <fieldset className="grid gap-2">
                <legend className="mb-1 text-sm font-medium">Orden</legend>
                {Object.entries(cat.ordenes).map(([k, t]) => <Opcion key={k} name="orden" checked={p.config.orden === k} onChange={() => setPaso(p.tipo, { config: { orden: k } })} titulo={t} />)}
              </fieldset>
              {!hogares && (
                <fieldset className="grid gap-2">
                  <legend className="mb-1 text-sm font-medium">Solo viviendas pendientes de visita</legend>
                  {Object.entries(cat.motivos_visita).map(([k, t]) => {
                    const on = p.config.motivos?.includes(k) ?? false;
                    return <Opcion key={k} tipo="checkbox" name={`motivo-${k}`} checked={on} titulo={t} onChange={() => setPaso(p.tipo, { config: { motivos: on ? p.config.motivos!.filter((m) => m !== k) : [...(p.config.motivos ?? []), k] } })} />;
                  })}
                  <p className="text-xs text-muted-foreground">Sin marcar ninguno, entran todas las viviendas de las zonas elegidas.</p>
                </fieldset>
              )}
            </>
          )}
          {p.tipo === 'redactar' && (
            <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
              <label htmlFor="usar-ia" className="grid gap-0.5 text-sm"><span className="font-medium">Redactar con el modelo local</span><span className="text-xs text-muted-foreground">Corre en este equipo, sin internet. Si tarda, se usa la plantilla.</span></label>
              <Switch id="usar-ia" checked={!!p.config.usar_ia} onCheckedChange={(v) => setPaso(p.tipo, { config: { usar_ia: v } })} />
            </div>
          )}
          {(p.tipo === 'redactar' || p.tipo === 'enviar') && <Button variant="outline" onClick={() => setAbierta({ tipo: p.tipo === 'redactar' ? 'plantillas' : 'destinatarios' })}>{p.tipo === 'redactar' ? <><MessageSquareText /> Editar los mensajes</> : <><Users /> Editar destinatarios y canales</>}</Button>}
        </div>
      );
    }
    if (abierta.tipo === 'destinatarios') {
      const canales = (Object.keys(cat.canales) as CanalFlujo[]).filter((k) => !hogares || cat.canales[k].hogares);
      return (
        <div className="grid gap-5">
          {hogares
            ? <p className="flex gap-2 rounded-xl border border-amber-600/40 bg-amber-50/60 p-3 text-sm dark:bg-amber-950/20"><Lock className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />Solo los hogares que aceptaron notificaciones reciben mensajes individuales (Ley 1581 de 2012). A los demás se les avisa con la alerta general de la zona o por visita.</p>
            : <Chips legend="Equipo que lo recibe" opciones={Object.entries(cat.roles_internos)} valor={f.destinatarios.internos} alCambiar={(v) => set({ destinatarios: { ...f.destinatarios, internos: v } })} />}
          <Chips legend="Canales" opciones={canales.map((k) => [k, cat.canales[k].nombre])} valor={f.canales}
            alCambiar={(v) => {
              const nuevos = v as CanalFlujo[];
              const pl = { ...f.plantillas };
              const base = f.plantillas[f.canales[0]] ?? '';
              for (const k of nuevos) if (!pl[k]) pl[k] = base; // un canal nuevo arranca con el texto del primero
              set({ canales: nuevos, plantillas: pl });
            }} />
          <p className="text-xs text-muted-foreground">Cada hogar recibe por su canal preferido, si está entre los elegidos.</p>
        </div>
      );
    }
    const canal = canalPl && f.canales.includes(canalPl) ? canalPl : f.canales[0];
    return (
      <div className="grid gap-4">
        {f.canales.length > 1 && (
          <div role="tablist" aria-label="Canal" className="inline-flex w-fit rounded-full border bg-muted/40 p-0.5">
            {f.canales.map((k) => { const I = ICONO_CANAL[k]; return (
              <button key={k} role="tab" type="button" aria-selected={k === canal} onClick={() => setCanalPl(k)}
                className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium', k === canal ? 'bg-background shadow-xs' : 'text-muted-foreground hover:text-foreground')}>
                <I className="size-3.5" aria-hidden />{cat.canales[k].nombre}
              </button>
            ); })}
          </div>
        )}
        {canal && <EditorPlantilla key={canal} canal={canal} catalogo={cat} ejemplo={ejemplo ? { ...ejemplo, zona: ejemplo.zona } : null}
          valor={f.plantillas[canal] ?? ''} alCambiar={(v) => set({ plantillas: { ...f.plantillas, [canal]: v } })} />}
      </div>
    );
  };

  return (
    <div className="grid gap-4">
      {/* Cabecera del flujo */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold tracking-tight">{f.nombre}</h3>
          <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground">{f.descripcion}</p>
          <p className="mt-1 text-xs text-muted-foreground">Versión {guardado.version}, guardada por {guardado.actualizado_por} el {fechaCorta(guardado.actualizado)}{sucio && <span className="ml-1 font-medium text-amber-800 dark:text-amber-300">· cambios sin guardar</span>}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={abrirHistorial}><History /> Historial</Button>
          <Button variant="outline" size="sm" onClick={verPrevia}><Eye /> Vista previa (no envía)</Button>
          <Button variant="outline" size="sm" onClick={() => setConfirmarEjecutar(true)} disabled={sucio || !guardado.activo || ejecutando}
            title={sucio ? 'Guarde los cambios antes de ejecutar' : !guardado.activo ? 'El flujo está apagado' : undefined}>
            {ejecutando ? <Loader2 className="animate-spin" /> : <Play />} Ejecutar ahora
          </Button>
          {sucio && <Button variant="ghost" size="sm" onClick={() => { setF(structuredClone(guardado)); setErrores([]); }}><RotateCcw /> Descartar</Button>}
          <Button size="sm" onClick={guardar} disabled={!sucio || guardando} className="bg-acento text-acento-foreground hover:bg-acento/90">
            {guardando ? <Loader2 className="animate-spin" /> : <Save />} Guardar cambios
          </Button>
        </div>
      </div>

      <div aria-live="polite">
        {aviso && <p className="flex items-start gap-2 rounded-xl border border-acento/30 bg-acento/5 p-3 text-sm"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-acento" aria-hidden />{aviso}</p>}
      </div>
      {errores.length > 0 && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          <p className="flex items-center gap-1.5 font-medium"><AlertCircle className="size-4" aria-hidden /> No se pudo completar. Revise esto:</p>
          <ul className="mt-1 list-disc pl-6">{errores.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      )}

      {/* Vista: lienzo con ramas o riel */}
      <div role="radiogroup" aria-label="Vista del flujo" className="inline-flex w-fit rounded-full border bg-muted/40 p-0.5">
        {([['lienzo', 'Lienzo', Waypoints], ['lista', 'Lista', List]] as const).map(([v, t, I]) => (
          <button key={v} type="button" role="radio" aria-checked={vista === v} onClick={() => cambiarVista(v)}
            className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium', vista === v ? 'bg-background shadow-xs' : 'text-muted-foreground hover:text-foreground')}>
            <I className="size-3.5" aria-hidden />{t}
          </button>
        ))}
      </div>
      {vista === 'lienzo' && (
        <LienzoFlujo idFlujo={f.id} hogares={hogares} bloques={bloques} bloqueado={bloqueado}
          faltantes={cat.orden_pasos.filter((t) => !f.pasos.some((p) => p.tipo === t))}
          nombresPasos={Object.fromEntries(cat.orden_pasos.map((t) => [t, cat.pasos[t].nombre])) as Record<TipoPaso, string>}
          alActivarPaso={(t, v) => setPaso(t, { activo: v })} alQuitarPaso={quitarPaso} alAgregarPaso={agregarPaso} />
      )}
      {/* El riel */}
      {vista === 'lista' && <ol aria-label={`Pasos del flujo ${f.nombre}`} className="grid">
        <Nodo etiqueta="Inicio" Icono={Zap} titulo={cat.disparadores[f.disparador.tipo].nombre}
          resumen={f.disparador.tipo === 'horario' ? `Todos los días a las ${f.disparador.hora}.` : cat.disparadores[f.disparador.tipo].descripcion} alAbrir={() => setAbierta({ tipo: 'disparador' })} />
        <Nodo etiqueta="Condiciones" Icono={SlidersHorizontal} titulo="Condiciones"
          resumen={`${umbralTxt[0].toUpperCase()}${umbralTxt.slice(1)}; niveles ${f.condiciones.niveles.map((k) => NIVEL_TXT[k].toLowerCase()).join(', ') || '—'}; ${f.condiciones.amenazas.map((k) => AMENAZA_TXT[k].toLowerCase()).join(', ') || '—'}${f.condiciones.probabilidad_min_pct != null ? `; probabilidad desde ${f.condiciones.probabilidad_min_pct} %` : ''}.`}
          alAbrir={() => setAbierta({ tipo: 'condiciones' })} />
        {f.pasos.map((p, i) => (
          <Nodo key={p.tipo} etiqueta={`Paso ${i + 1}`} Icono={ICONO_PASO[p.tipo]} titulo={cat.pasos[p.tipo].nombre} resumen={resumenPaso(p)}
            apagado={!p.activo} destacado={p.tipo === 'aprobacion' && p.activo} candado={p.tipo === 'aprobacion' && hogares ? 'Obligatorio' : undefined}
            alAbrir={() => setAbierta({ tipo: 'paso', paso: p.tipo })} />
        ))}
        <Nodo etiqueta="Destino" Icono={hogares ? BellRing : Users} titulo="A quién le llega" resumen={destTxt} alAbrir={() => setAbierta({ tipo: 'destinatarios' })} />
        <Nodo etiqueta="Mensajes" Icono={MessageSquareText} titulo="Mensajes" resumen={`Plantilla para ${f.canales.map((k) => cat.canales[k].nombre).join(', ')}.`} alAbrir={() => setAbierta({ tipo: 'plantillas' })} ultimo />
      </ol>}
      {lista.flujos.find((x) => x.id === f.id) && guardado.origen && <p className="text-xs text-muted-foreground">De dónde sale este flujo: {guardado.origen}</p>}

      {/* Panel lateral de edición */}
      <Sheet open={!!abierta} onOpenChange={(o) => !o && setAbierta(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-lg"
          onCloseAutoFocus={(e) => { const el = origenFoco.current; if (el?.isConnected) { e.preventDefault(); el.focus(); } origenFoco.current = null; }}>
          <SheetHeader className="pr-12">
            <SheetTitle>{tituloSeccion}</SheetTitle>
            <SheetDescription>Los cambios quedan en borrador hasta que toque «Guardar cambios».</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">{panel()}</div>
        </SheetContent>
      </Sheet>

      {/* Vista previa: no envía */}
      <Dialog open={!!prueba} onOpenChange={(o) => !o && setPrueba(null)}>
        <DialogContent className="flex max-h-[90dvh] flex-col gap-4 overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Vista previa de «{f.nombre}»{sucio ? ' (borrador)' : ''}</DialogTitle>
            <DialogDescription>Qué pasaría ahora mismo con el clima real y los datos del territorio. No se envía ningún mensaje.</DialogDescription>
          </DialogHeader>
          {prueba?.cargando && <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-busy="true"><Loader2 className="size-4 animate-spin" aria-hidden /> Consultando el clima y los datos…</p>}
          {prueba?.error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{prueba.error}</p>}
          {prueba?.r && <ResultadoPrueba r={prueba.r} />}
        </DialogContent>
      </Dialog>

      {/* Historial */}
      <Sheet open={verHistorial} onOpenChange={setVerHistorial}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader className="pr-12"><SheetTitle>Historial de versiones</SheetTitle><SheetDescription>Quién cambió qué y cuándo. Restaurar crea una versión nueva; no borra nada.</SheetDescription></SheetHeader>
          <ol className="grid gap-2 px-4 pb-6">
            {!historial && <li className="text-sm text-muted-foreground" aria-busy="true">Cargando…</li>}
            {historial?.map((v) => (
              <li key={v.version} className="rounded-2xl border p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold">Versión {v.version}{v.version === guardado.version && <span className="ml-2 rounded-full bg-acento/10 px-2 py-0.5 text-xs font-medium text-acento">Vigente</span>}</p>
                    <p className="text-xs text-muted-foreground">{v.usuario} · {fechaCorta(v.fecha)}</p>
                  </div>
                  {v.version !== guardado.version && <Button size="xs" variant="outline" onClick={() => setRestaurar(v)}><RotateCcw /> Restaurar</Button>}
                </div>
                <ul className="mt-1.5 list-disc pl-5 text-sm text-muted-foreground">{v.cambios.map((c) => <li key={c}>{c}</li>)}</ul>
              </li>
            ))}
          </ol>
        </SheetContent>
      </Sheet>

      <Dialog open={confirmarEjecutar} onOpenChange={(o) => !ejecutando && setConfirmarEjecutar(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Ejecutar «{f.nombre}» ahora?</DialogTitle>
            <DialogDescription>
              {guardado.pasos.some((p) => p.tipo === 'aprobacion' && p.activo)
                ? 'Se revisa con el clima de este momento. Si alguna zona cumple las condiciones, el aviso queda en la bandeja y nadie lo recibe hasta que una persona de Prevención lo apruebe.'
                : `Se revisa con el clima de este momento. Si alguna zona cumple las condiciones, se envía ya a ${guardado.destinatarios.internos.map((r) => cat.roles_internos[r]).join(' y ')} por ${guardado.canales.map((k) => cat.canales[k].nombre).join(', ')}.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmarEjecutar(false)} disabled={ejecutando}>Cancelar</Button>
            <Button onClick={ejecutar} disabled={ejecutando} className="bg-acento text-acento-foreground hover:bg-acento/90">{ejecutando ? <Loader2 className="animate-spin" /> : <Play />} Ejecutar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!restaurar} onOpenChange={(o) => !o && setRestaurar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Restaurar la versión {restaurar?.version}?</DialogTitle>
            <DialogDescription>El flujo vuelve a como estaba el {fechaCorta(restaurar?.fecha)}. Se guarda como una versión nueva y la actual queda en el historial.{sucio ? ' Los cambios sin guardar se pierden.' : ''}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRestaurar(null)}>Cancelar</Button>
            <Button onClick={confirmarRestaurar} className="bg-acento text-acento-foreground hover:bg-acento/90"><RotateCcw /> Restaurar versión {restaurar?.version}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

