import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Phone } from 'lucide-react';
import { cn } from '@/lib/utils';
import { publico, type Amenaza, type Consejos } from '@/lib/publico';
import { AMENAZAS } from './contenido';

type Momento = 'antes' | 'durante' | 'despues';
type Paso = 1 | 2 | 3 | 'fin';

const MOMENTOS: { k: Momento; t: string; d: string }[] = [
  { k: 'antes', t: 'Todavía no pasa', d: 'Quiero prepararme' },
  { k: 'durante', t: 'Está pasando ahora', d: 'Llueve fuerte, se mueve la tierra o hay fuego cerca' },
  { k: 'despues', t: 'Ya pasó', d: 'Quiero saber cómo volver con seguridad' },
];

/** «¿Qué hago ahora?»: tres preguntas y los pasos que aplican. No pide ni guarda datos. */
export function Asistente() {
  const [consejos, setConsejos] = useState<Consejos[]>([]);
  const [paso, setPaso] = useState<Paso>(1);
  const [amenaza, setAmenaza] = useState<Amenaza | null>(null);
  const [momento, setMomento] = useState<Momento | null>(null);
  const [ayuda, setAyuda] = useState<boolean | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => { publico.consejos().then((r) => setConsejos(r.consejos)).catch(() => {}); }, []);
  // Solo se enfoca al cambiar de paso, nunca al cargar la página.
  const primero = useRef(true);
  useEffect(() => { if (primero.current) { primero.current = false; return; } titulo.current?.focus({ preventScroll: true }); }, [paso]);

  const c = consejos.find((x) => x.tipo_amenaza === amenaza);
  const atras = () => setPaso((p) => (p === 'fin' ? 3 : p === 3 ? 2 : 1));
  const opcion = (sel: boolean, t: string, d: string, on: () => void) => (
    <button type="button" onClick={on} aria-pressed={sel}
      className={cn('flex w-full flex-col items-start gap-0.5 rounded-xl border border-white/15 bg-white/5 px-4 py-3.5 text-left transition-colors hover:border-white/40 hover:bg-white/10',
        sel && 'border-[#5ee6c0] bg-white/10')}>
      <b className="font-semibold text-white">{t}</b><span className="text-sm text-white/70">{d}</span>
    </button>
  );
  const pregunta = (t: string, hijos: React.ReactNode, n: number) => (
    <>
      <p className="text-xs font-medium tracking-wider text-[#5ee6c0] uppercase">Pregunta {n} de 3</p>
      <h3 ref={titulo} tabIndex={-1} className="titulo mt-2 text-xl font-semibold text-white outline-none sm:text-2xl">{t}</h3>
      <div className="mt-5 grid gap-2.5">{hijos}</div>
    </>
  );

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:p-7" aria-live="polite">
      <div className="mb-6 flex gap-1.5" aria-hidden>
        {[1, 2, 3].map((n) => <i key={n} className={cn('h-1 flex-1 rounded-full transition-colors', (paso === 'fin' || n <= paso) ? 'bg-[#5ee6c0]' : 'bg-white/15')} />)}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={String(paso)} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.22 }}>
          {paso === 1 && pregunta('¿Qué le preocupa?', (Object.keys(AMENAZAS) as Amenaza[]).map((k) =>
            <div key={k}>{opcion(amenaza === k, AMENAZAS[k].nombre, AMENAZAS[k].senales[0], () => { setAmenaza(k); setPaso(2); })}</div>), 1)}
          {paso === 2 && pregunta('¿En qué momento está?', MOMENTOS.map((m) =>
            <div key={m.k}>{opcion(momento === m.k, m.t, m.d, () => { setMomento(m.k); setPaso(3); })}</div>), 2)}
          {paso === 3 && pregunta('¿En su casa hay alguien que necesite ayuda para moverse?', [
            <div key="si">{opcion(ayuda === true, 'Sí', 'Niños pequeños, adultos mayores, personas con discapacidad o enfermas', () => { setAyuda(true); setPaso('fin'); })}</div>,
            <div key="no">{opcion(ayuda === false, 'No', 'Todos pueden salir por sus propios medios', () => { setAyuda(false); setPaso('fin'); })}</div>,
          ], 3)}
          {paso === 'fin' && amenaza && momento && (
            <>
              <p className="text-xs font-medium tracking-wider text-[#5ee6c0] uppercase">{AMENAZAS[amenaza].nombre} · {MOMENTOS.find((m) => m.k === momento)!.t}</p>
              <h3 ref={titulo} tabIndex={-1} className="titulo mt-2 text-xl font-semibold text-white outline-none sm:text-2xl">Esto es lo que debe hacer</h3>
              {momento === 'durante' && (
                <a href="tel:123" className="mt-4 flex items-center gap-3 rounded-xl bg-red-700 px-4 py-3 font-semibold text-white hover:bg-red-800">
                  <Phone className="size-5" aria-hidden />Si hay peligro inmediato, llame al 123
                </a>
              )}
              <ol className="mt-4 space-y-2.5">
                {ayuda && (
                  <li className="flex gap-3 rounded-xl bg-white/10 p-3 text-sm text-white">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#5ee6c0] text-xs font-bold text-[#0a1628]">!</span>
                    {momento === 'despues' ? 'Revise primero cómo están quienes necesitan ayuda y que tengan sus medicinas.' : 'Salga primero con quien necesita ayuda y tenga a mano sus medicinas. Si no pueden salir, llame al 123 y diga cuántas personas son.'}
                  </li>
                )}
                {(c?.[momento] ?? []).map((t, i) => (
                  <li key={t} className="flex gap-3 rounded-xl bg-white/5 p-3 text-sm text-white/90">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-xs font-semibold">{i + 1}</span>{t}
                  </li>
                ))}
              </ol>
              <div className="mt-5 flex flex-wrap gap-2">
                <a href="#top" className="inline-flex min-h-11 items-center rounded-xl bg-[#5ee6c0] px-4 font-semibold text-[#0a1628] hover:bg-[#7cf0d0]">Ver el riesgo de mi barrio</a>
                <button type="button" onClick={() => { setPaso(1); setAmenaza(null); setMomento(null); setAyuda(null); }} className="inline-flex min-h-11 items-center rounded-xl border border-white/25 px-4 text-white hover:bg-white/10">Empezar de nuevo</button>
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>
      {paso !== 1 && (
        <button type="button" onClick={atras} className="mt-5 inline-flex min-h-10 items-center gap-1.5 text-sm text-white/70 hover:text-white">
          <ArrowLeft className="size-4" aria-hidden />Volver
        </button>
      )}
    </div>
  );
}
