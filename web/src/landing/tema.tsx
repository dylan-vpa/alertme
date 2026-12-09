import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';

// Tema claro/oscuro compartido con /app y /app/login: localStorage «tema» = 'oscuro' | 'claro'.
// Sin elección guardada manda el sistema. El script en línea de index.html lo aplica antes de pintar.
export type Tema = 'claro' | 'oscuro';
const CLAVE = 'tema';

function guardado(): Tema | null {
  try {
    const t = localStorage.getItem(CLAVE);
    return t === 'oscuro' || t === 'dark' ? 'oscuro' : t === 'claro' || t === 'light' ? 'claro' : null;
  } catch { return null; }
}

const sistema = (): Tema => (matchMedia('(prefers-color-scheme: dark)').matches ? 'oscuro' : 'claro');

function aplicar(t: Tema) {
  const r = document.documentElement;
  r.classList.toggle('dark', t === 'oscuro');
  r.style.colorScheme = t === 'oscuro' ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'oscuro' ? '#0b1220' : '#0f766e');
}

/** Tema vigente y cómo cambiarlo (lo guarda y avisa a los demás toggles con el evento «tema»). */
export function useTema(): [Tema, (t: Tema) => void] {
  const [tema, setTema] = useState<Tema>(() => guardado() ?? sistema());
  useEffect(() => {
    aplicar(tema);
  }, [tema]);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const alSistema = () => { if (!guardado()) setTema(sistema()); };
    const alEvento = (e: Event) => setTema((e as CustomEvent<Tema>).detail);
    const alStorage = (e: StorageEvent) => { if (e.key === CLAVE) setTema(guardado() ?? sistema()); };
    mq.addEventListener('change', alSistema);
    window.addEventListener('tema', alEvento);
    window.addEventListener('storage', alStorage);
    return () => { mq.removeEventListener('change', alSistema); window.removeEventListener('tema', alEvento); window.removeEventListener('storage', alStorage); };
  }, []);
  const cambiar = (t: Tema) => {
    try { localStorage.setItem(CLAVE, t); } catch { /* almacenamiento no disponible */ }
    window.dispatchEvent(new CustomEvent<Tema>('tema', { detail: t }));
  };
  return [tema, cambiar];
}

/** Botón de tema: sol o luna que giran al cambiar. */
export function BotonTema({ className, conTexto }: { className?: string; conTexto?: boolean }) {
  const [tema, cambiar] = useTema();
  const oscuro = tema === 'oscuro';
  const accion = oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  return (
    <button type="button" onClick={() => cambiar(oscuro ? 'claro' : 'oscuro')} aria-label={conTexto ? undefined : accion} title={accion}
      className={cn('relative inline-flex h-10 min-w-10 items-center justify-center gap-2 overflow-hidden rounded-full border bg-background/60 px-2.5 text-sm font-medium transition-colors hover:bg-muted', className)}>
      <span className="relative size-5">
        <AnimatePresence initial={false} mode="wait">
          <motion.span key={tema} className="absolute inset-0 flex items-center justify-center"
            initial={{ y: 14, rotate: -90, opacity: 0 }} animate={{ y: 0, rotate: 0, opacity: 1 }} exit={{ y: -14, rotate: 90, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}>
            {oscuro ? <Moon className="size-[1.1rem]" aria-hidden /> : <Sun className="size-[1.1rem]" aria-hidden />}
          </motion.span>
        </AnimatePresence>
      </span>
      {conTexto && <span>{oscuro ? 'Modo oscuro' : 'Modo claro'}<span className="sr-only">. {accion}</span></span>}
    </button>
  );
}
