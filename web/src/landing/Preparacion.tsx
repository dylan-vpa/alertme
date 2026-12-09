import { useId, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';

const ITEMS = [
  { id: 'punto', t: 'Punto de encuentro', d: 'Toda la familia sabe a dónde ir si tienen que salir.' },
  { id: 'ruta', t: 'Ruta de salida', d: 'Conocen por dónde salir hacia un lugar alto y seguro.' },
  { id: 'mochila', t: 'Mochila de emergencia', d: 'Linterna, radio, botiquín, agua y comida para unos días.' },
  { id: 'documentos', t: 'Documentos protegidos', d: 'Cédulas, registros y papeles de la casa en bolsa plástica.' },
  { id: 'numeros', t: 'Números a mano', d: '123, bomberos 119 y un familiar que viva en otra zona.' },
  { id: 'cuidado', t: 'Quién ayuda a quién', d: 'Está acordado quién se encarga de niños, mayores o mascotas.' },
] as const;

const TEXTO = (p: number) =>
  p === 100 ? '¡Su hogar está listo! Revise la mochila cada seis meses.'
    : p >= 67 ? 'Va bien. Le faltan pocos pasos.'
      : p >= 34 ? 'Tiene una base. Complete lo que falta esta semana.'
        : 'Empiece hoy: con dos o tres pasos ya está mucho más seguro.';

/** «¿Qué tan preparado está su hogar?»: cuenta local en la página; no se envía nada. */
export function Preparacion() {
  const id = useId();
  const [hecho, setHecho] = useState<Set<string>>(new Set());
  const pct = Math.round((100 * hecho.size) / ITEMS.length);
  const faltan = ITEMS.filter((x) => !hecho.has(x.id));
  const R = 52, C = 2 * Math.PI * R;
  const cambiar = (k: string) => setHecho((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className="grid gap-8 lg:grid-cols-[1.15fr_1fr] lg:gap-12">
      <fieldset>
        <legend className="sr-only">Marque lo que ya tiene su hogar</legend>
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {ITEMS.map((x) => {
            const on = hecho.has(x.id);
            return (
              <li key={x.id}>
                <label className={cn('flex h-full cursor-pointer gap-3 rounded-xl border bg-card p-4 transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/40',
                  on ? 'border-acento bg-acento/5' : 'hover:bg-muted/60')}>
                  <input type="checkbox" checked={on} onChange={() => cambiar(x.id)} className="sr-only" aria-describedby={`${id}-${x.id}`} />
                  <span aria-hidden className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors', on ? 'border-acento bg-acento text-white' : 'bg-background')}>
                    {on && <Check className="size-3.5" strokeWidth={3} />}
                  </span>
                  <span>
                    <span className="block font-medium">{x.t}</span>
                    <span id={`${id}-${x.id}`} className="mt-0.5 block text-sm text-muted-foreground">{x.d}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>

      <div className="rounded-2xl border bg-card p-6 lg:sticky lg:top-24 lg:self-start">
        <div className="flex items-center gap-5">
          <svg viewBox="0 0 120 120" className="size-28 shrink-0 -rotate-90" aria-hidden>
            <circle cx="60" cy="60" r={R} fill="none" stroke="var(--muted)" strokeWidth="10" />
            <motion.circle cx="60" cy="60" r={R} fill="none" stroke="var(--acento)" strokeWidth="10" strokeLinecap="round"
              strokeDasharray={C} initial={false} animate={{ strokeDashoffset: C * (1 - pct / 100) }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
          </svg>
          <div>
            <output aria-live="polite" className="titulo block text-4xl font-semibold tabular-nums">{pct} %</output>
            <p className="text-sm text-muted-foreground">preparado</p>
          </div>
        </div>
        <p className="mt-4 font-medium text-pretty">{TEXTO(pct)}</p>
        {faltan.length > 0 && faltan.length < ITEMS.length && (
          <p className="mt-2 text-sm text-muted-foreground">Le falta: {faltan.map((x) => x.t.toLowerCase()).join(', ')}.</p>
        )}
        <a href="https://portal.gestiondelriesgo.gov.co/simulacro/Documents/FORMATO-PLAN-FAMILIAR.pdf" target="_blank" rel="noreferrer"
          className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-acento underline-offset-4 hover:underline">
          Arme su plan completo con el formato de la UNGRD<ExternalLink className="size-3.5" aria-hidden /><span className="sr-only">(abre en otra pestaña)</span>
        </a>
        <p className="mt-3 text-xs text-muted-foreground">La cuenta se hace en su navegador: no enviamos ni guardamos sus respuestas.</p>
      </div>
    </div>
  );
}
