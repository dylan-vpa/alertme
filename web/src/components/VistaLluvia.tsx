import { useEffect, useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { BellRing, CloudRain, ShieldOff, Send } from 'lucide-react';
import type { Datos } from '@/App';
import type { AlertaLluvia, ResultadoNotificacion, Rol } from '@/lib/types';
import { api } from '@/lib/api';
import { n } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { DivisorPanel, useAnchoPanel } from './ui/divisor-panel';
import { Mapa } from './Mapa';
import { CanalesNotificacion } from './CanalesNotificacion';
import { Boton } from './ui/boton';
import { Card } from './ui/card';

type Serie = Awaited<ReturnType<typeof api.lluviaSerie>>;

const columnasLluvia = 'grid grid-cols-[2rem_repeat(24,minmax(24px,1fr))] gap-[2px]';

function colorLluvia(mm: number) {
  if (mm <= 0.2) return '#f4f4f5';
  if (mm < 5) return 'rgb(72 198 255 / .22)';
  if (mm < 12) return 'rgb(72 198 255 / .45)';
  if (mm < 20) return 'rgb(72 198 255 / .8)';
  if (mm < 30) return '#f59e0b';
  return '#ea580c';
}

export function VistaLluvia({ rol, d }: { rol: Rol; d: Datos }) {
  const anchoPanel = useAnchoPanel('lluvia');
  const [serie, setSerie] = useState<Serie | null>(null);
  const [hora, setHora] = useState<string | null>(null);
  const [horaEnFoco, setHoraEnFoco] = useState<string | null>(null);
  const [alertas, setAlertas] = useState<AlertaLluvia[]>([]);
  const [notif, setNotif] = useState<Record<string, ResultadoNotificacion | 'enviando'>>({});

  useEffect(() => { api.lluviaSerie().then(setSerie); }, []);

  // Máximo por hora entre estaciones y, para cada hora, cuántas zonas superan su umbral (cálculo local para el selector).
  const resumen = useMemo(() => {
    if (!serie) return null;
    const umbral = new Map(d.plan.map((z) => [z.id_zona, z.umbral_lluvia_mm_h]));
    return serie.horas.map((h, i) => {
      let max = 0, enAlerta = 0;
      for (const e of serie.estaciones) {
        const mm = serie.serie[e.id][i]; max = Math.max(max, mm);
        for (const z of e.zonas) { const u = umbral.get(z); if (u != null && mm >= u) enAlerta++; }
      }
      return { h, max, enAlerta };
    });
  }, [serie, d.plan]);

  const picos = useMemo(() => resumen?.filter((r) => r.enAlerta > 0) ?? [], [resumen]);
  useEffect(() => {
    if (hora || !picos.length) return;
    setHora([...picos].sort((a, b) => b.enAlerta - a.enAlerta || b.max - a.max)[0].h);
  }, [picos, hora]);

  useEffect(() => {
    if (!hora) return;
    let vivo = true;
    setNotif({});
    api.alertasLluvia(rol, hora).then((a) => vivo && setAlertas([...a].sort((x, y) => Number(y.en_alerta) - Number(x.en_alerta) || (y.lluvia_mm_h / (y.umbral || 99)) - (x.lluvia_mm_h / (x.umbral || 99)))));
    return () => { vivo = false; };
  }, [hora, rol]);

  const nombre = useMemo(() => new Map(d.plan.map((z) => [z.id_zona, z.nombre_zona])), [d.plan]);
  const enAlerta = alertas.filter((a) => a.en_alerta);
  const dias = resumen ? Array.from({ length: Math.ceil(resumen.length / 24) }, (_, i) => resumen.slice(i * 24, i * 24 + 24)) : [];
  const horaTabulable = horaEnFoco ?? hora ?? dias[0]?.[0].h;
  const fechaLarga = hora ? new Date(hora.replace(' ', 'T')).toLocaleString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : '';

  function navegarLluvia(evento: KeyboardEvent<HTMLButtonElement>, dia: number, columna: number) {
    switch (evento.key) {
      case 'ArrowLeft': columna--; break;
      case 'ArrowRight': columna++; break;
      case 'ArrowUp': dia--; break;
      case 'ArrowDown': dia++; break;
      case 'Home':
        if (evento.ctrlKey) dia = 0;
        columna = 0;
        break;
      case 'End':
        if (evento.ctrlKey) dia = dias.length - 1;
        columna = dias[dia].length - 1;
        break;
      default: return;
    }

    evento.preventDefault();
    if (!dias[dia]?.[columna]) return;
    evento.currentTarget.closest('[role="grid"]')
      ?.querySelector<HTMLButtonElement>(`[data-celda-lluvia="${dia}-${columna}"]`)?.focus();
  }

  const simular = async (id: string) => {
    setNotif((s) => ({ ...s, [id]: 'enviando' }));
    const r = await api.simularNotificacion(id);
    setNotif((s) => ({ ...s, [id]: r }));
  };

  return (
    // Un solo lienzo que se desplaza (como el Asistente): el mapa queda fijo arriba en móvil y a la derecha desde tablet.
    <div className="scroll-fino absolute inset-0 overflow-y-auto bg-background">
    <div ref={anchoPanel.contenedor} style={anchoPanel.estilo} className={cn('grid min-h-full', anchoPanel.columnas ?? '@3xl:grid-cols-[minmax(0,45%)_minmax(0,1fr)] @5xl:grid-cols-[440px_minmax(0,1fr)] @7xl:grid-cols-[480px_minmax(0,1fr)]')}>
      <div className="min-w-0 px-4 py-5 @2xl:px-5">
        <h1 className="text-xl font-semibold tracking-tight">Alerta por lluvia</h1>
        <p className="mt-1 text-sm text-muted-foreground">Lluvia por hora en las 4 estaciones, septiembre de 2026. Elija una hora para ver qué zonas superan su umbral.</p>

        {/* Calendario hora a hora */}
        <Card size="sm" className="mt-5 gap-0 px-3 shadow-xs">
          {dias.length > 0 && (
            <div className="max-h-96 overflow-auto scroll-pt-6 scroll-ps-8" tabIndex={-1}>
              <div className="w-max min-w-full space-y-[2px]" role="grid" aria-label="Lluvia máxima por hora">
                <div role="row" className={cn(columnasLluvia, 'sticky top-0 z-10 h-6 items-center bg-card text-[0.5625rem] text-tinta-3')}>
                  <span role="columnheader" className="sticky left-0 bg-card pr-1 text-right">Día</span>
                  {Array.from({ length: 24 }, (_, h) => (
                    <span key={h} role="columnheader" aria-label={`${h}:00`} className="text-center num">{h % 6 === 0 ? h : ''}</span>
                  ))}
                </div>
                {dias.map((fila, dia) => (
                  <div key={fila[0].h} role="row" className={columnasLluvia}>
                    <span role="rowheader" className="sticky left-0 z-1 flex items-center justify-end bg-card pr-1 text-[0.625rem] text-tinta-3 num">{Number(fila[0].h.slice(8, 10))}</span>
                    {fila.map((c, columna) => {
                      const etiqueta = `${c.h}, ${c.max.toLocaleString('es-CO')} mm/h${c.enAlerta ? `, ${c.enAlerta} zonas en alerta` : ''}`;
                      return (
                        <div key={c.h} role="gridcell" aria-selected={hora === c.h}>
                          <button type="button" data-celda-lluvia={`${dia}-${columna}`} tabIndex={horaTabulable === c.h ? 0 : -1}
                            aria-label={etiqueta} title={etiqueta}
                            onFocus={() => setHoraEnFoco(c.h)}
                            onKeyDown={(evento) => navegarLluvia(evento, dia, columna)}
                            onClick={() => { setHoraEnFoco(c.h); setHora(c.h); }}
                            className={cn('block h-[24px] w-full rounded-[2px] hover:brightness-95 focus-visible:-outline-offset-4', hora === c.h && 'ring-2 ring-menta ring-inset')}
                            style={{ background: colorLluvia(c.max) }} />
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[0.6875rem] text-tinta-3">
            {[[0.1, 'Seco'], [3, '< 5'], [10, '5 a 12'], [15, '12 a 20'], [25, '20 a 30'], [35, '30 o más']].map(([v, t]) => (
              <span key={t as string} className="flex items-center gap-1"><span className="size-2.5 rounded-[2px]" style={{ background: colorLluvia(v as number) }} />{t}</span>
            ))}
            <span>mm/h</span>
          </div>
          {picos.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              <span className="self-center text-xs text-tinta-3">Horas con alerta:</span>
              {picos.slice(0, 8).map((p) => (
                <button key={p.h} onClick={() => setHora(p.h)} className={cn('h-11 rounded-md px-2.5 text-xs num outline-none focus-visible:ring-3 focus-visible:ring-ring/50 @3xl:h-7', hora === p.h ? 'bg-alerta text-white' : 'bg-alerta/10 text-alerta hover:bg-alerta/20')}>
                  {p.h.slice(8, 10)}/09 {p.h.slice(11)}
                </button>
              ))}
            </div>
          )}
        </Card>

        <div className="mt-6 flex items-baseline justify-between gap-3">
          <h2 className="text-[0.9375rem] font-semibold first-letter:uppercase">{fechaLarga}</h2>
          <span className={cn('shrink-0 text-sm num', enAlerta.length ? 'text-alerta' : 'text-tinta-3')}>{enAlerta.length} en alerta</span>
        </div>

        <ul className="mt-3 space-y-2">
          {alertas.map((a) => {
            const r = notif[a.id_zona];
            const k = a.umbral ? Math.min(1.4, a.lluvia_mm_h / a.umbral) : 0;
            return (
              <li key={a.id_zona} className={cn('rounded-xl border p-3.5 shadow-xs transition-colors', a.en_alerta ? 'border-alerta/40 bg-alerta/[.07]' : 'bg-card')}>
                <div className="flex items-start gap-2.5">
                  {a.en_alerta ? <BellRing className="mt-0.5 size-4 shrink-0 animate-pulso text-alerta" /> : <CloudRain className="mt-0.5 size-4 shrink-0 text-tinta-3" />}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{nombre.get(a.id_zona) ?? a.id_zona}</div>
                    <div className="text-[0.6875rem] text-tinta-3">{a.nombre_estacion ?? a.estacion}</div>
                  </div>
                  <div className="text-right text-sm num"><span className={a.en_alerta ? 'text-alerta' : ''}>{a.lluvia_mm_h.toLocaleString('es-CO')}</span><span className="text-tinta-3"> / {a.umbral ?? '—'} mm/h</span></div>
                </div>
                <div className="relative mt-2.5 h-1.5 rounded-full bg-foreground/6" aria-hidden>
                  <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(k / 1.4) * 100}%`, background: a.en_alerta ? '#f59e0b' : '#0ea5e9' }} />
                  <div className="absolute -top-1 -bottom-1 w-px bg-tinta-2" style={{ left: `${(1 / 1.4) * 100}%` }} title="Umbral" />
                </div>
                {a.en_alerta && rol === 'funcionario' && (
                  <div className="mt-3">
                    {!r ? (
                      <Boton variante="alerta" tam="sm" onClick={() => simular(a.id_zona)}><Send className="size-3.5" /> Simular notificación</Boton>
                    ) : r === 'enviando' ? (
                      <span className="text-xs text-tinta-2 animate-pulso">Preparando mensajes…</span>
                    ) : (
                      <div className="animate-aparece grid grid-cols-2 gap-2">
                        <div className="rounded-lg bg-menta/10 p-2.5">
                          <div className="titulo num text-2xl text-menta">{n(r.enviados)}</div>
                          <div className="text-[0.6875rem] text-tinta-2">enviados (simulado)</div>
                          <CanalesNotificacion r={r} className="mt-1 text-[0.6875rem] text-tinta-3" />
                        </div>
                        <div className="rounded-lg bg-foreground/[.04] p-2.5">
                          <div className="titulo num flex items-center gap-1.5 text-2xl"><ShieldOff className="size-4 text-tinta-3" />{n(r.omitidos_sin_consentimiento)}</div>
                          <div className="text-[0.6875rem] text-tinta-2">omitidos: no dieron consentimiento</div>
                        </div>
                        {r.mensaje_individual && (
                          <blockquote className="col-span-2 rounded-lg border-l-2 border-menta/60 bg-foreground/[.03] px-3 py-2 text-xs leading-relaxed text-tinta-2">{r.mensaje_individual}</blockquote>
                        )}
                        <p className="col-span-2 text-[0.6875rem] text-tinta-3">{r.nota ?? 'Simulación: no se envió ningún mensaje. Solo se notifica a hogares que aceptaron (Ley 1581 de 2012).'}</p>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {rol === 'publico' && <p className="mt-4 text-xs text-tinta-3">Las notificaciones a hogares solo las gestiona un funcionario.</p>}
      </div>
      {/* Mapa: arriba en móvil y a la derecha desde tablet, en caja redondeada con margen como en el Asistente. */}
      <div className="sticky top-0 z-20 order-first h-[34dvh] bg-background px-3 pb-1 @3xl:order-last @3xl:h-[calc(100dvh-3.5rem)] @3xl:self-start @3xl:p-3 @3xl:pt-0 @3xl:pl-1">
        <DivisorPanel panel={anchoPanel} etiqueta="Ancho del panel de lluvia" />
        <div className="relative size-full overflow-hidden rounded-xl border shadow-xs">
          <Mapa zonas={d.zonas} rellenoIzquierdo={40} zonasAlerta={enAlerta.map((a) => a.id_zona)} />
          {enAlerta.length > 0 && (
            <div className="absolute top-3 left-3 z-10 flex animate-aparece items-center gap-2 rounded-full border border-alerta/40 bg-card/95 px-3.5 py-1.5 text-sm shadow-xs backdrop-blur">
              <BellRing className="size-4 text-alerta" /> {enAlerta.length} {enAlerta.length === 1 ? 'zona supera' : 'zonas superan'} su umbral
            </div>
          )}
        </div>
      </div>
    </div>
    </div>
  );
}
