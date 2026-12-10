// Bandeja del agente: avisos que esperan la aprobación de una persona de Prevención y resultado de los envíos.
// También muestra qué conexiones están listas (clima, canales y revisión automática) y qué falta configurar.
import { useCallback, useEffect, useState } from 'react';
import { Check, CloudRain, Inbox, Loader2, RefreshCw, Send, X } from 'lucide-react';
import type { Rol } from '@/lib/types';
import { cn } from '@/lib/utils';
import { nombreFuenteClima } from '@/lib/clima';
import { Button } from '../ui/button';
import type { Conexiones, Ejecucion, EstadoEjecucion } from './tipos';
import { apiAgente, dec, fechaCorta } from './api';

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e));

const ESTADO_TXT: Record<EstadoEjecucion, { texto: string; clase: string }> = {
  esperando_aprobacion: { texto: 'Espera aprobación', clase: 'border-amber-600/40 text-amber-800 dark:text-amber-300' },
  enviando: { texto: 'Enviando', clase: 'border-sky-600/40 text-sky-800 dark:text-sky-300' },
  finalizada: { texto: 'Finalizada', clase: 'border-emerald-600/40 text-emerald-800 dark:text-emerald-300' },
  cancelada: { texto: 'Descartada', clase: 'text-muted-foreground' },
  vencida: { texto: 'Vencida', clase: 'text-muted-foreground' },
};

const RESULTADO_TXT: Record<string, string> = { enviado: 'enviados', publicado: 'publicados en la app', no_enviado: 'no enviados', error: 'con error' };

function EstadoConexiones({ c }: { c: Conexiones | null }) {
  if (!c) return null;
  const canales = Object.entries(c.canales).filter(([k]) => k !== 'app_interna');
  return (
    <ul className="grid gap-1.5 text-xs" aria-label="Conexiones del agente">
      <li className="flex items-start gap-2">
        <CloudRain className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        {c.clima.listo
          ? <span>Clima: {nombreFuenteClima(c.clima.fuente)}, {c.clima.zonas} zonas, actualizado {fechaCorta(c.clima.actualizado_en)}{c.clima.desactualizado ? ' (desactualizado)' : ''}.</span>
          : <span className="text-amber-800 dark:text-amber-300">Clima: {c.clima.problema}</span>}
      </li>
      {canales.map(([k, e]) => (
        <li key={k} className="flex items-start gap-2">
          <Send className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          {e.listo
            ? <span>{k === 'sms' ? 'SMS' : k === 'whatsapp' ? 'WhatsApp' : 'Llamadas'}: listo{e.modo ? ` (modo ${e.modo})` : ''}.</span>
            : <span className="text-amber-800 dark:text-amber-300">{k === 'sms' ? 'SMS' : k === 'whatsapp' ? 'WhatsApp' : 'Llamadas'}: {e.problema}</span>}
        </li>
      ))}
      <li className="flex items-start gap-2 text-muted-foreground">
        <RefreshCw className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {c.motor.activo ? `Revisión automática cada ${c.motor.intervalo_min} min${c.motor.ultima_revision ? `; última: ${fechaCorta(c.motor.ultima_revision)}` : ''}.` : 'Revisión automática apagada en el servidor.'}
      </li>
    </ul>
  );
}

function Aviso({ e, rol, alCambiar }: { e: Ejecucion; rol: Rol; alCambiar: () => void }) {
  const [ocupado, setOcupado] = useState<'aprobar' | 'descartar' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const espera = e.estado === 'esperando_aprobacion';
  const accion = async (cual: 'aprobar' | 'descartar') => {
    if (cual === 'aprobar' && !window.confirm(`¿Aprobar y enviar «${e.flujo.nombre}» a ${e.destinatarios} destinatarios?`)) return;
    setOcupado(cual); setError(null);
    try { await (cual === 'aprobar' ? apiAgente.aprobar(rol, e.id) : apiAgente.descartar(rol, e.id)); alCambiar(); }
    catch (x) { setError(mensaje(x)); } finally { setOcupado(null); }
  };
  const est = ESTADO_TXT[e.estado];
  return (
    <li className="grid gap-2 rounded-2xl border bg-card p-3 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold">{e.flujo.nombre}</p>
          <p className="text-xs text-muted-foreground">{e.origen === 'automatico' ? 'Automático' : `Manual (${e.creado_por})`} · {fechaCorta(e.creado_en)} · {e.destinatarios} destinatarios</p>
        </div>
        <span className={cn('rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium', est.clase)}>{est.texto}</span>
      </div>
      {e.zonas_detalle.length > 0 && (
        <p className="text-xs">Zonas: {e.zonas_detalle.slice(0, 4).map((z) => `${z.nombre_zona}${z.lluvia_mm_h != null ? ` (${dec(z.lluvia_mm_h)} de ${dec(z.umbral_mm_h)} mm/h)` : ''}`).join('; ')}{e.zonas_detalle.length > 4 ? '…' : ''}</p>
      )}
      {e.mensajes[0] && <p className="rounded-xl bg-muted/50 p-2 text-xs">{e.mensajes[0].texto}</p>}
      {e.problemas.length > 0 && <ul className="text-xs text-amber-800 dark:text-amber-300">{e.problemas.map((p) => <li key={p}>{p}</li>)}</ul>}
      {e.resumen && <p className="text-xs">Resultado: {Object.entries(e.resumen).map(([k, n]) => `${n} ${RESULTADO_TXT[k] ?? k}`).join(', ')}{e.aprobado_por ? `. Aprobó ${e.aprobado_por}` : ''}.</p>}
      {error && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{error}</p>}
      {espera && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
          <span className="text-xs text-muted-foreground">Vence {fechaCorta(e.vence_en)}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={!!ocupado} onClick={() => accion('descartar')}>{ocupado === 'descartar' ? <Loader2 className="animate-spin" /> : <X />} Descartar</Button>
            <Button size="sm" disabled={!!ocupado} onClick={() => accion('aprobar')} className="bg-acento text-acento-foreground hover:bg-acento/90">{ocupado === 'aprobar' ? <Loader2 className="animate-spin" /> : <Check />} Aprobar y enviar</Button>
          </div>
        </div>
      )}
    </li>
  );
}

export function Bandeja({ rol, recarga }: { rol: Rol; recarga: number }) {
  const [lista, setLista] = useState<Ejecucion[] | null>(null);
  const [con, setCon] = useState<Conexiones | null>(null);
  const [error, setError] = useState<string | null>(null);
  const leer = useCallback(() => {
    apiAgente.ejecuciones(rol).then((r) => { setLista(r.ejecuciones); setError(null); }).catch((e) => setError(mensaje(e)));
    apiAgente.conexiones(rol).then(setCon).catch(() => setCon(null));
  }, [rol]);
  useEffect(() => { leer(); }, [leer, recarga]);
  const pendientes = lista?.filter((e) => e.estado === 'esperando_aprobacion') ?? [];
  const resto = lista?.filter((e) => e.estado !== 'esperando_aprobacion').slice(0, 8) ?? [];
  return (
    <section aria-labelledby="t-bandeja" className="grid gap-3 rounded-2xl border bg-card/50 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="t-bandeja" className="flex items-center gap-2 text-base font-semibold"><Inbox className="size-[1.125rem] text-acento" aria-hidden /> Bandeja de avisos</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">Nada sale a los hogares sin que una persona de Prevención lo apruebe con su cuenta.</p>
        </div>
        <Button size="sm" variant="outline" onClick={leer}><RefreshCw /> Actualizar</Button>
      </div>
      <EstadoConexiones c={con} />
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
      {lista && !lista.length && <p className="text-sm text-muted-foreground">Todavía no hay avisos. Cuando un flujo se ejecute, su borrador aparece aquí.</p>}
      {pendientes.length > 0 && <ul className="grid gap-2" aria-label="Esperando aprobación">{pendientes.map((e) => <Aviso key={e.id} e={e} rol={rol} alCambiar={leer} />)}</ul>}
      {resto.length > 0 && (
        <details className="grid gap-2">
          <summary className="cursor-pointer text-sm font-medium">Anteriores ({resto.length})</summary>
          <ul className="mt-2 grid gap-2">{resto.map((e) => <Aviso key={e.id} e={e} rol={rol} alCambiar={leer} />)}</ul>
        </details>
      )}
    </section>
  );
}
