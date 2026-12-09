import { useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValueEvent, useScroll, useTransform } from 'motion/react';
import { useQuieto } from './accesibilidad';
import { BellRing, CloudDrizzle, CloudRain, CloudLightning } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Lluvia, TituloGota } from './animaciones';

// Ejemplo con los datos de la demo: Las Garzas en la hora de más lluvia del mes (47 mm/h, umbral de la zona 40 mm/h).
const PICO = 47, UMBRAL = 40, TOPE = 60;

const ETAPAS = [
  { icono: CloudDrizzle, t: 'Empieza a llover', d: 'Las estaciones miden la lluvia cada hora. Todavía no hay de qué preocuparse.' },
  { icono: CloudRain, t: 'La lluvia se pone fuerte', d: 'Seguimos la lluvia sobre su zona y la comparamos con el límite que la zona aguanta.' },
  { icono: CloudLightning, t: 'Pasa el límite: le avisamos', d: 'Le llega un mensaje corto con qué hacer, por WhatsApp, SMS o llamada.' },
];

/**
 * «Así le llega la alerta»: al bajar, la lluvia arrecia, el pluviómetro se llena y, al cruzar el umbral
 * de la zona, llega el aviso al celular. Con movimiento reducido se muestra el estado final, sin fijar la sección.
 */
export function Pluviometro() {
  const quieto = useQuieto();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const mm = useTransform(scrollYProgress, [0.05, 0.85], [0, PICO], { clamp: true });
  const intensidad = useTransform(mm, [0, PICO], [0.08, 1]);
  const alto = useTransform(mm, (v) => `${(v / TOPE) * 100}%`);
  const color = useTransform(mm, [0, 25, UMBRAL - 1, UMBRAL], ['#2dd4bf', '#38bdf8', '#f59e0b', '#ef4444']);
  const [valor, setValor] = useState(quieto ? PICO : 0);
  useMotionValueEvent(mm, 'change', (v) => setValor(Math.round(v)));
  const v = quieto ? PICO : valor;
  const etapa = v >= UMBRAL ? 2 : v >= 18 ? 1 : 0;

  return (
    <section aria-labelledby="pluvio-t" className="relative bg-[#0a1628] text-white">
      <div ref={ref} className={cn(!quieto && 'h-[260vh]')}>
        <div className={cn('relative overflow-hidden', !quieto && 'sticky top-0 flex h-[100svh] items-center')}>
          <Lluvia intensidad={quieto ? 0.4 : intensidad} />
          <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(50rem_30rem_at_80%_10%,rgb(94_230_192/0.10),transparent_70%)]" />
          <div className="relative mx-auto grid w-full max-w-[90rem] px-6 md:px-12 xl:px-24 gap-8 pt-24 pb-12 sm:py-16 lg:grid-cols-[1.15fr_0.85fr] lg:items-center lg:gap-16">
            <div>
              <p className="text-sm font-medium text-[#5ee6c0]">Así le llega la alerta</p>
              <h2 id="pluvio-t" className="titulo mt-2 text-3xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-5xl">
                <TituloGota texto="Usted no tiene que estar pendiente de la lluvia. AlertMe sí." />
              </h2>
              <ol className="mt-8 grid gap-2 sm:mt-10">
                {ETAPAS.map((e, i) => (
                  <li key={e.t} aria-current={i === etapa ? 'step' : undefined}
                    className={cn('flex gap-4 rounded-2xl border p-4 transition-[background-color,border-color,opacity] duration-500',
                      i === etapa ? 'border-white/25 bg-white/[0.07]' : 'border-transparent opacity-55', i !== etapa && 'max-lg:hidden')}>
                    <e.icono className={cn('mt-0.5 size-6 shrink-0', i === 2 && i === etapa ? 'text-red-400' : 'text-[#5ee6c0]')} aria-hidden />
                    <div>
                      <p className="font-semibold">{e.t}</p>
                      <p className="mt-1 text-pretty text-white/75">{e.d}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mt-4 text-xs text-white/60">Ejemplo con los datos de la demo: Las Garzas en la hora de más lluvia del mes.</p>
            </div>

            {/* Pluviómetro y aviso */}
            <div className="relative flex items-end justify-center gap-5 pb-12 sm:gap-8" role="img"
              aria-label={`Pluviómetro: ${PICO} milímetros por hora, por encima del límite de la zona (${UMBRAL} mm/h). Se envía la alerta.`}>
              <div className="relative h-60 w-24 shrink-0 sm:h-[26rem] sm:w-32">
                <div className="absolute inset-0 overflow-hidden rounded-[2rem] border-2 border-white/25 bg-white/[0.04]">
                  <motion.div className="absolute inset-x-0 bottom-0" style={{ height: quieto ? `${(PICO / TOPE) * 100}%` : alto, background: quieto ? '#ef4444' : color }}>
                    <div className="absolute inset-x-0 top-0 h-3 -translate-y-1/2 rounded-[50%] bg-white/30" />
                  </motion.div>
                  {[10, 20, 30, 50].map((m) => (
                    <div key={m} className="absolute right-0 left-0 flex items-center gap-1" style={{ bottom: `${(m / TOPE) * 100}%` }}>
                      <span className="h-px w-3 bg-white/40" /><span className="rounded bg-[#0a1628]/85 px-1 text-[0.6875rem] text-white tabular-nums">{m}</span>
                    </div>
                  ))}
                </div>
                <div className="absolute -right-2 left-[-0.5rem] border-t-2 border-dashed border-amber-300" style={{ bottom: `${(UMBRAL / TOPE) * 100}%` }}>
                  <span className="absolute -top-6 right-0 rounded-full bg-amber-300 px-2 py-0.5 text-[0.6875rem] font-semibold whitespace-nowrap text-[#0a1628] max-sm:hidden">Límite {UMBRAL}</span>
                </div>
                <p className="absolute -bottom-12 left-1/2 -translate-x-1/2 text-center whitespace-nowrap">
                  <span className="titulo text-3xl font-semibold tabular-nums">{v}</span><span className="ml-1 text-sm text-white/70">mm/h</span>
                </p>
              </div>

              <div className="relative h-64 w-[min(12rem,calc(100vw-10rem))] sm:h-80 sm:w-60">
                <div className="absolute inset-0 rounded-[2.2rem] border-[6px] border-white/15 bg-[#111c33] p-3 shadow-2xl">
                  <div className="mx-auto h-1.5 w-14 rounded-full bg-white/15" />
                  <p className="mt-3 text-center text-[0.6875rem] text-white/55">13:00</p>
                  <AnimatePresence>
                    {etapa === 2 && (
                      <motion.div initial={{ y: -24, opacity: 0, scale: 0.96 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: -16, opacity: 0 }}
                        transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                        className="mt-3 rounded-2xl bg-white p-3 text-[#0a1628] shadow-lg">
                        <p className="flex items-center gap-1.5 text-[0.6875rem] font-semibold"><BellRing className="size-3.5 text-red-600" aria-hidden />AlertMe · ahora</p>
                        <p className="mt-1 text-[0.8125rem] leading-snug font-semibold">Alerta por lluvia en Las Garzas</p>
                        <p className="mt-1 text-[0.75rem] leading-snug text-[#334155]">Aléjese de arroyos y cauces. Suba lo de valor. Si hay peligro, llame al 123.</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                  {etapa < 2 && <p className="mt-10 text-center text-xs text-white/45">Sin alertas</p>}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
