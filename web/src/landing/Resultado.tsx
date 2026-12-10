import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { BellRing, CloudRain, ExternalLink, Phone, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MarcaNivel } from '@/components/ui/nivel';
import { NIVEL, n } from '@/lib/dominio';
import type { Nivel } from '@/lib/types';
import { cn } from '@/lib/utils';
import type { Amenaza, NivelPublico, ResumenPublico } from '@/lib/publico';
import { AMENAZAS } from './contenido';

// Variantes oscuras (AA sobre fondo oscuro) de los colores de nivel, solo para la landing.
const MOMENTOS = ['antes', 'durante', 'despues'] as const;

/** Flechas, Inicio y Fin para pestañas y radios: mueve la selección y el foco. */
function flechas(e: React.KeyboardEvent<HTMLElement>, n: number, actual: number, elegir: (i: number) => void) {
  const k = e.key;
  const j = k === 'ArrowRight' || k === 'ArrowDown' ? (actual + 1) % n : k === 'ArrowLeft' || k === 'ArrowUp' ? (actual - 1 + n) % n : k === 'Home' ? 0 : k === 'End' ? n - 1 : -1;
  if (j < 0) return;
  e.preventDefault(); elegir(j);
  const hijos = e.currentTarget.querySelectorAll<HTMLElement>('[role=tab],[role=radio]');
  requestAnimationFrame(() => hijos[j]?.focus());
}

const FONDO_OSC: Record<Nivel, string> = { critico: 'dark:bg-red-950/40', alto: 'dark:bg-orange-950/40', medio: 'dark:bg-yellow-950/30', bajo: 'dark:bg-blue-950/40' };
const TEXTO_OSC: Record<Nivel, string> = { critico: 'dark:text-red-300', alto: 'dark:text-orange-300', medio: 'dark:text-yellow-200', bajo: 'dark:text-blue-300' };

const A_NIVEL: Record<NivelPublico, Nivel> = { muy_alto: 'critico', alto: 'alto', medio: 'medio', bajo: 'bajo' };
const ORDEN: NivelPublico[] = ['muy_alto', 'alto', 'medio', 'bajo'];
const NOMBRE: Record<NivelPublico, string> = { muy_alto: 'Muy alto', alto: 'Alto', medio: 'Medio', bajo: 'Bajo' };

const QUE_SIGNIFICA: Record<NivelPublico, string> = {
  muy_alto: 'La mitad o más de las viviendas tienen riesgo alto o muy alto. Prepárese ya y esté atento a las alertas.',
  alto: 'Una de cada cuatro viviendas o más tiene riesgo alto o muy alto. Tenga listo su plan familiar.',
  medio: 'Algunas viviendas tienen riesgo alto. Conozca qué hacer y revise su casa.',
  bajo: 'Pocas viviendas tienen riesgo alto. Igual conviene estar preparado.',
};

const fecha = (s: string | null) => {
  if (!s) return '';
  const d = new Date(s.replace(' ', 'T'));
  return Number.isNaN(+d) ? s : d.toLocaleString('es-CO', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
};

export function Resultado({ r, simulandoPico, alSimularPico, alInscribirse, amenazaPreferida }: {
  r: ResumenPublico; simulandoPico: boolean; alSimularPico: (v: boolean) => void; alInscribirse: () => void; amenazaPreferida?: Amenaza | null;
}) {
  const [momento, setMomento] = useState<'antes' | 'durante' | 'despues'>('antes');
  const [amenaza, setAmenaza] = useState(0);
  // La amenaza elegida en el buscador abre su pestaña de «qué hacer» (si el lugar la tiene).
  useEffect(() => {
    const i = amenazaPreferida ? r.consejos.findIndex((x) => x.tipo_amenaza === amenazaPreferida) : -1;
    setAmenaza(i >= 0 ? i : 0);
  }, [r, amenazaPreferida]);
  const nivel = r.nivel ? A_NIVEL[r.nivel] : null;
  const titulo = r.tipo === 'barrio' ? r.barrio : r.nombre_zona;
  const c = r.consejos[Math.min(amenaza, r.consejos.length - 1)];
  const conLluvia = r.zonas.filter((z) => z.lluvia);

  return (
    <motion.article initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
      aria-labelledby="resultado-titulo" className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      {/* Cabecera: nivel en lenguaje simple */}
      <div className={cn('border-b p-5 sm:p-7', nivel && NIVEL[nivel].fondo.replace(/border-\S+/, ''), nivel && FONDO_OSC[nivel])}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm text-foreground/75">{r.tipo === 'barrio' ? 'Barrio' : 'Zona de amenaza'} · {r.localidad}</p>
            <h2 id="resultado-titulo" tabIndex={-1} className="titulo mt-1 text-2xl font-semibold outline-none sm:text-3xl">{titulo}</h2>
            {r.tipo === 'zona' && r.barrios && <p className="mt-1 text-sm text-foreground/75">Barrios: {r.barrios.join(', ')}</p>}
          </div>
          {nivel && r.nivel && (
            <div className={cn('flex items-center gap-3 rounded-xl border bg-background px-4 py-3', NIVEL[nivel].texto, TEXTO_OSC[nivel])}>
              <MarcaNivel nivel={nivel} className="size-5" />
              <div>
                <p className="text-xs font-medium tracking-wide uppercase opacity-80">Nivel de riesgo</p>
                <p className="text-xl font-semibold">{NOMBRE[r.nivel]}</p>
              </div>
            </div>
          )}
        </div>
        {r.nivel && <p className="mt-4 max-w-2xl text-pretty text-foreground/90">{QUE_SIGNIFICA[r.nivel]}</p>}
      </div>

      <div className="grid gap-0 lg:grid-cols-[1fr_1.15fr]">
        {/* Cifras agregadas */}
        <section aria-labelledby="cifras" className="border-b p-5 sm:p-7 lg:border-r lg:border-b-0">
          <h3 id="cifras" className="text-sm font-medium text-muted-foreground">Viviendas del {r.tipo === 'barrio' ? 'barrio' : 'área'} según su riesgo</h3>
          {r.desglose_suprimido || !r.por_nivel ? (
            <p className="mt-3 text-sm">Hay muy pocas viviendas registradas: para proteger a las familias solo mostramos el nivel general.</p>
          ) : (
            <>
              <p className="mt-3 text-pretty">
                <span className="text-3xl font-semibold tabular-nums">{n(r.viviendas_alto_o_muy_alto)}</span>
                <span className="text-muted-foreground"> de {n(r.viviendas)} viviendas tienen riesgo alto o muy alto</span>
              </p>
              <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-muted" role="img"
                aria-label={ORDEN.map((k) => `${NOMBRE[k]}: ${r.por_nivel![k]}`).join(', ')}>
                {ORDEN.map((k) => r.por_nivel![k] > 0 && (
                  <motion.div key={k} initial={{ width: 0 }} animate={{ width: `${(100 * r.por_nivel![k]) / (r.viviendas || 1)}%` }}
                    transition={{ duration: 0.6, ease: [0.2, 0.8, 0.2, 1] }} style={{ background: NIVEL[A_NIVEL[k]].color }} />
                ))}
              </div>
              <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                {ORDEN.map((k) => (
                  <li key={k} className="flex items-center gap-2">
                    <MarcaNivel nivel={A_NIVEL[k]} />
                    <span>{NOMBRE[k]}</span>
                    <span className="ml-auto tabular-nums text-muted-foreground">{n(r.por_nivel![k])}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">{n(r.personas)} personas viven en estas viviendas. Cifras del {r.tipo}: nunca datos de una casa o una familia.</p>
            </>
          )}
        </section>

        {/* Alerta de lluvia */}
        <section aria-labelledby="lluvia" className="p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="lluvia" className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><CloudRain className="size-4" aria-hidden />Alerta por lluvia</h3>
            {r.lluvia_hora_pico && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={simulandoPico} onChange={(e) => alSimularPico(e.target.checked)} className="size-4 accent-[var(--acento)]" />
                Simular la lluvia más fuerte del mes
              </label>
            )}
          </div>
          {conLluvia.length === 0 ? (
            <p className="mt-3 text-sm">{r.consejos.every((x) => x.tipo_amenaza === 'incendio_forestal') ? 'Esta amenaza no depende de la lluvia: el riesgo sube en temporada seca.' : r.lluvia_codigo === 'CLIMA_SIN_DATOS' ? 'Sin conexión al servicio de clima: por ahora no hay datos de lluvia para esta zona.' : 'No hay datos de lluvia para esta zona.'}</p>
          ) : (
            <ul className="mt-3 space-y-2.5" aria-live="polite">
              {conLluvia.map((z) => {
                const l = z.lluvia!;
                return (
                  <li key={z.id_zona} className={cn('rounded-xl border p-3', l.en_alerta ? 'border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950/40' : 'bg-background')}>
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium">{z.nombre_zona}</p>
                      <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
                        l.en_alerta ? 'bg-red-700 text-white' : 'bg-muted text-foreground')}>
                        {l.en_alerta ? <><BellRing className="size-3" aria-hidden />En alerta</> : 'Sin alerta'}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {l.lluvia_mm_h == null ? 'Sin lectura' : `${l.lluvia_mm_h} mm/h`}{l.max_24h_mm_h != null ? ` ahora, hasta ${l.max_24h_mm_h} mm/h en 24 h,` : ''} de {l.umbral_mm_h} mm/h que activan la alerta · {l.estacion}
                    </p>
                    {l.en_alerta && l.accion && <p className="mt-1.5 text-sm font-medium text-red-900 dark:text-red-300">{l.accion}</p>}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            {simulandoPico || r.lluvia_fuente === 'historico_reto'
              ? `Simulación con la hora de más lluvia del mes: ${fecha(r.lluvia_fecha_hora).replace(/\.$/, '')}.`
              : r.lluvia_codigo === 'CLIMA_SIN_DATOS' ? 'Sin datos del servicio de clima.'
                : r.lluvia_fuente === 'muestra' ? `Datos de muestra (lluvia de esa hora y de las 24 horas siguientes) al ${fecha(r.fecha_demo ?? r.lluvia_fecha_hora).replace(/\.$/, '')}. No es la lluvia de hoy.`
                : `Pronóstico de ${r.lluvia_fuente === 'openweather' ? 'OpenWeather' : 'Open-Meteo'} (ahora y próximas 24 horas), actualizado ${fecha(r.lluvia_fecha_hora).replace(/\.$/, '')}${r.lluvia_desactualizada ? ' · desactualizado: sin conexión' : ''}.`}
          </p>
        </section>
      </div>

      {/* Qué hacer */}
      <section aria-labelledby="que-hacer" className="border-t p-5 sm:p-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h3 id="que-hacer" className="titulo text-xl font-semibold">Qué hacer</h3>
          {r.consejos.length > 1 && (
            <div role="radiogroup" aria-label="Amenaza" className="flex flex-wrap gap-1" onKeyDown={(e) => flechas(e, r.consejos.length, amenaza, setAmenaza)}>
              {r.consejos.map((x, i) => (
                <Button key={x.tipo_amenaza} variant={i === amenaza ? 'secondary' : 'ghost'} size="sm" role="radio" aria-checked={i === amenaza} tabIndex={i === amenaza ? 0 : -1} onClick={() => setAmenaza(i)}>
                  {AMENAZAS[x.tipo_amenaza].nombre}
                </Button>
              ))}
            </div>
          )}
        </div>
        <div role="tablist" aria-label="Momento" className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1"
          onKeyDown={(e) => flechas(e, MOMENTOS.length, MOMENTOS.indexOf(momento), (i) => setMomento(MOMENTOS[i]))}>
          {MOMENTOS.map((k) => (
            <button key={k} role="tab" id={`tab-${k}`} aria-selected={momento === k} tabIndex={momento === k ? 0 : -1} aria-controls="panel-momento" type="button" onClick={() => setMomento(k)}
              className={cn('min-h-10 rounded-lg text-sm font-medium transition-colors', momento === k ? 'bg-background shadow-sm' : 'text-foreground/70 hover:text-foreground')}>
              {k === 'antes' ? 'Antes' : k === 'durante' ? 'Durante' : 'Después'}
            </button>
          ))}
        </div>
        <div id="panel-momento" role="tabpanel" aria-labelledby={`tab-${momento}`}>
        <ol className="mt-4 grid gap-2.5 sm:grid-cols-2">
          {c[momento].map((t, i) => (
            <motion.li key={`${c.tipo_amenaza}-${momento}-${i}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}
              className="flex gap-3 rounded-xl border bg-background p-3 text-sm">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-acento/10 text-xs font-semibold text-acento">{i + 1}</span>
              <span className="text-pretty">{t}</span>
            </motion.li>
          ))}
        </ol>
        </div>

        <div className="mt-6 flex flex-col gap-4 rounded-xl border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Phone className="size-5 shrink-0 text-acento" aria-hidden />
            <p className="text-sm">En una emergencia llame al <a href="tel:123" className="font-semibold underline underline-offset-4">123</a>. Incendios: bomberos <a href="tel:119" className="font-semibold underline underline-offset-4">119</a>.</p>
          </div>
          <Button onClick={alInscribirse} size="lg" className="h-11 rounded-xl px-4">
            <BellRing data-icon="inline-start" aria-hidden />Recibir alertas de {r.tipo === 'barrio' ? 'este barrio' : 'esta zona'}
          </Button>
        </div>

        <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <ShieldCheck className="size-3.5" aria-hidden />
          Recomendaciones generales de preparación. Versión oficial:
          {r.fuentes.map((f, i) => (
            <span key={f.id}>
              <a href={f.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2 hover:text-foreground">
                {f.nombre}<ExternalLink className="size-3" aria-hidden /><span className="sr-only">(abre en otra pestaña)</span>
              </a>{i < r.fuentes.length - 1 ? ' · ' : '.'}
            </span>
          ))}
        </p>
      </section>
    </motion.article>
  );
}
