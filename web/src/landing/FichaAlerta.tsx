import { useEffect, useRef, useState } from 'react';
import { animate, motion, useInView } from 'motion/react';
import { useQuieto } from './accesibilidad';
import { CloudRain, MessageCircle, RotateCcw } from 'lucide-react';
import { publico, type ResumenPublico } from '@/lib/publico';

/**
 * Boletín de alerta animado: la lluvia sube hasta pasar el umbral de la zona, cae el sello «En alerta»
 * y aparece el aviso que recibiría la familia. Usa datos reales del sample (la hora de más lluvia del mes).
 */
export function FichaAlerta({ barrio = 'Las Garzas' }: { barrio?: string }) {
  const [r, setR] = useState<ResumenPublico | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  const visto = useInView(caja, { once: true, margin: '-120px' });
  const quieto = useQuieto();
  const [mm, setMm] = useState(0);
  const [fase, setFase] = useState<0 | 1 | 2>(0); // 0 midiendo, 1 sello, 2 mensaje
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    // Primero la hora pico (viene en cualquier respuesta), luego el barrio a esa hora.
    publico.barrio(barrio).then((a) => publico.barrio(barrio, a.lluvia_hora_pico)).then(setR).catch(() => {});
  }, [barrio]);

  const z = r?.zonas.find((x) => x.lluvia?.en_alerta) ?? r?.zonas.find((x) => x.lluvia);
  const l = z?.lluvia;
  const max = l ? Math.max(l.lluvia_mm_h ?? 0, l.umbral_mm_h) * 1.25 : 60;

  useEffect(() => {
    if (!l || !visto) return;
    const fin = l.lluvia_mm_h ?? 0;
    if (quieto) { setMm(fin); setFase(2); return; }
    setMm(0); setFase(0);
    const c = animate(0, fin, { duration: 2.2, ease: [0.3, 0.1, 0.3, 1], onUpdate: (v) => setMm(v) });
    const t1 = setTimeout(() => setFase(1), 2300);
    const t2 = setTimeout(() => setFase(2), 3300);
    return () => { c.stop(); clearTimeout(t1); clearTimeout(t2); };
  }, [l, visto, quieto, vuelta]);

  const hora = r?.lluvia_fecha_hora ? new Date(r.lluvia_fecha_hora.replace(' ', 'T')).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';
  const pasa = l ? mm >= l.umbral_mm_h : false;

  return (
    <div ref={caja} className="relative">
      <figure aria-label={l ? `Ejemplo con datos de la demo: en ${barrio} llovieron ${l.lluvia_mm_h} mm/h y el umbral de la zona es ${l.umbral_mm_h} mm/h; la alerta se activa y la familia recibe un aviso.` : 'Ejemplo de alerta por lluvia'}
        className="relative overflow-hidden rounded-2xl border bg-card p-5 shadow-lg shadow-black/5 sm:p-6">
        <div aria-hidden>
          <div className="flex items-start justify-between gap-4 border-b border-dashed pb-4">
            <div className="pr-32 sm:pr-36">
              <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Boletín de alerta por lluvia</p>
              <p className="titulo mt-1 text-lg font-semibold">{z?.nombre_zona ?? 'Zona de inundación'}</p>
            </div>
            <span className="absolute top-4 right-4 rounded-md bg-muted px-2 py-1 font-mono text-xs sm:top-5 sm:right-5">{z?.id_zona ?? 'ZI-00'}</span>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 py-4 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-muted-foreground">Barrio</dt><dd className="font-medium">{barrio}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Estación</dt><dd className="font-medium">{l?.estacion ?? '—'}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Lectura</dt><dd className="font-medium">{hora}</dd></div>
          </dl>

          {/* Pluviómetro */}
          <div className="rounded-xl bg-muted/60 p-4">
            <div className="flex items-end justify-between">
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><CloudRain className="size-4" />Lluvia en la última hora</span>
              <span className={`titulo text-3xl font-semibold tabular-nums transition-colors ${pasa ? 'text-red-700 dark:text-red-300' : ''}`}>{mm.toFixed(0)}<small className="ml-1 text-sm font-normal text-muted-foreground">mm/h</small></span>
            </div>
            <div className="relative mt-3 h-3 rounded-full bg-background">
              <div className="h-full rounded-full transition-colors" style={{ width: `${(100 * mm) / max}%`, background: pasa ? '#b91c1c' : '#3d8fd1' }} />
              {l && (
                <div className="absolute -top-1.5 -bottom-1.5 w-0.5 bg-foreground" style={{ left: `${(100 * l.umbral_mm_h) / max}%` }}>
                  <span className="absolute top-5 -translate-x-1/2 text-[0.6875rem] whitespace-nowrap text-muted-foreground">umbral {l.umbral_mm_h}</span>
                </div>
              )}
            </div>
            <div className="h-5" />
          </div>
        </div>

        {/* Sello */}
        <motion.div aria-hidden initial={false}
          animate={fase >= 1 ? { opacity: 1, scale: 1, rotate: -8 } : { opacity: 0, scale: 1.6, rotate: -8 }}
          transition={{ type: 'spring', stiffness: 420, damping: 22 }}
          className="pointer-events-none absolute top-3 right-3 rounded-xl border-[3px] border-red-700 bg-background/95 px-3.5 pt-2 pb-1.5 text-center text-red-700 dark:border-red-400 dark:text-red-300 shadow-md sm:right-8">
          <span className="titulo block text-2xl leading-none font-bold tracking-tight uppercase">En alerta</span>
          <small className="block text-[0.6875rem] font-semibold">Supera el umbral de la zona</small>
        </motion.div>
      </figure>

      {/* Aviso que recibe la familia */}
      <motion.div aria-hidden initial={false}
        animate={fase >= 2 ? { opacity: 1, y: 0 } : { opacity: 0, y: 14 }} transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
        className="relative -mt-6 ml-auto w-[88%] rounded-2xl rounded-tr-sm border bg-[#e7f8ef] p-3.5 text-sm shadow-lg shadow-black/10 sm:w-[78%]">
        <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-900"><MessageCircle className="size-3.5" />WhatsApp · aviso de ejemplo</p>
        <p className="mt-1 text-pretty text-emerald-950">Alerta por lluvia en {barrio}. Aléjese de arroyos y cauces, no cruce calles inundadas y suba a un lugar alto. Emergencias: 123.</p>
      </motion.div>

      <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>Datos de ejemplo: la hora de más lluvia del mes.</span>
        {!quieto && (
          <button type="button" onClick={() => setVuelta((v) => v + 1)} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 hover:text-foreground">
            <RotateCcw className="size-3.5" aria-hidden />Repetir
          </button>
        )}
      </div>
    </div>
  );
}
