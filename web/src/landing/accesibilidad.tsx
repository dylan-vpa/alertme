import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useReducedMotion } from 'motion/react';
import { Accessibility, Square, Volume2, X } from 'lucide-react';
import { cn } from '@/lib/utils';

// Preferencias de accesibilidad de la landing: se guardan en localStorage «accesibilidad» y se aplican como
// clases en <html> (accesibilidad.css). El script en línea de index.html las aplica antes de pintar.
export type Texto = 'normal' | 'grande' | 'muy-grande';
export interface Prefs { texto: Texto; contraste: boolean; quieto: boolean; subrayar: boolean; espaciado: boolean }
const CLAVE = 'accesibilidad';
const BASE: Prefs = { texto: 'normal', contraste: false, quieto: false, subrayar: false, espaciado: false };

function leerPrefs(): Prefs {
  try { return { ...BASE, ...JSON.parse(localStorage.getItem(CLAVE) || '{}') }; } catch { return BASE; }
}

let actual = typeof window === 'undefined' ? BASE : leerPrefs();
const oyentes = new Set<() => void>();

function aplicar(p: Prefs) {
  const c = document.documentElement.classList;
  c.toggle('a11y-texto-grande', p.texto === 'grande');
  c.toggle('a11y-texto-muy-grande', p.texto === 'muy-grande');
  c.toggle('a11y-contraste', p.contraste);
  c.toggle('a11y-quieto', p.quieto);
  c.toggle('a11y-subrayar', p.subrayar);
  c.toggle('a11y-espaciado', p.espaciado);
}

function guardar(p: Prefs) {
  actual = p;
  try { localStorage.setItem(CLAVE, JSON.stringify(p)); } catch { /* sin almacenamiento */ }
  aplicar(p);
  oyentes.forEach((f) => f());
}

if (typeof window !== 'undefined') {
  aplicar(actual);
  window.addEventListener('storage', (e) => { if (e.key === CLAVE) { actual = leerPrefs(); aplicar(actual); oyentes.forEach((f) => f()); } });
}

export function usePrefs(): [Prefs, (cambio: Partial<Prefs>) => void] {
  const p = useSyncExternalStore((f) => { oyentes.add(f); return () => { oyentes.delete(f); }; }, () => actual, () => BASE);
  return [p, (cambio) => guardar({ ...actual, ...cambio })];
}

/** Movimiento reducido: lo pide el sistema o la persona en el menú de accesibilidad. */
export function useQuieto(): boolean {
  const sistema = useReducedMotion();
  const [p] = usePrefs();
  return !!sistema || p.quieto;
}

/** Igual que useQuieto, para código imperativo (scroll, contadores). */
export const sinMovimiento = () =>
  matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('a11y-quieto');

/* ───────────── Leer en voz alta (speechSynthesis del navegador; nada sale al servidor) ───────────── */

function vozEspanol(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  const voces = speechSynthesis.getVoices().filter((v) => /^es([-_]|$)/i.test(v.lang));
  return voces.find((v) => /^es[-_]CO$/i.test(v.lang)) ?? voces.find((v) => /^es[-_](419|US|MX)$/i.test(v.lang)) ?? voces[0] ?? null;
}

function useVoz() {
  const [voz, setVoz] = useState<SpeechSynthesisVoice | null>(() => vozEspanol());
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') return;
    const f = () => setVoz(vozEspanol());
    f();
    speechSynthesis.addEventListener('voiceschanged', f);
    return () => speechSynthesis.removeEventListener('voiceschanged', f);
  }, []);
  return voz;
}

const BLOQUE = 'P,H1,H2,H3,H4,LI,DT,DD,LABEL,LEGEND,BUTTON,A,SUMMARY,TD,TH,OUTPUT';

/** Texto legible de un elemento: omite lo decorativo (aria-hidden) y separa bloques con pausas. */
export function textoLegible(raiz: Element): string {
  const partes: string[] = [];
  let ultimo: Element | null = null;
  const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('[aria-hidden="true"],script,style,[hidden]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.textContent?.replace(/\s+/g, ' ').trim();
    if (!t) continue;
    const b = n.parentElement?.closest(BLOQUE) ?? null;
    if (partes.length && b !== ultimo && !/[.:;?!]$/.test(partes[partes.length - 1])) partes[partes.length - 1] += '.';
    partes.push(t);
    ultimo = b;
  }
  return partes.join(' ');
}

/** Qué leer: el resultado de la búsqueda si se ve, si no la sección que ocupa el centro de la pantalla. */
function objetivo(): Element | null {
  const res = document.querySelector('#resultado > *');
  const centro = innerHeight / 2;
  const enVista = (el: Element) => { const r = el.getBoundingClientRect(); return r.top < innerHeight && r.bottom > 0; };
  if (res && enVista(res)) return res;
  const secciones = [...document.querySelectorAll('main section, main > div[id], footer')];
  return secciones.find((s) => { const r = s.getBoundingClientRect(); return r.top <= centro && r.bottom >= centro; }) ?? secciones.find(enVista) ?? null;
}

function trozos(t: string, max = 220): string[] {
  const out: string[] = [];
  let cur = '';
  for (const f of t.split(/(?<=[.:;?!])\s+/)) {
    if ((cur + ' ' + f).length > max && cur) { out.push(cur); cur = f; } else cur = cur ? `${cur} ${f}` : f;
  }
  if (cur) out.push(cur);
  return out;
}

function useLector() {
  const voz = useVoz();
  const [leyendo, setLeyendo] = useState(false);
  useEffect(() => () => { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); }, []);
  const detener = () => { speechSynthesis.cancel(); setLeyendo(false); };
  const leer = () => {
    const el = objetivo();
    if (!el || !voz) return;
    speechSynthesis.cancel();
    const partes = trozos(textoLegible(el));
    partes.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p);
      u.lang = voz.lang; u.rate = 0.95;
      try { u.voice = voz; } catch { /* algunas implementaciones solo aceptan sus propias voces */ }
      if (i === partes.length - 1) { u.onend = () => setLeyendo(false); u.onerror = () => setLeyendo(false); }
      speechSynthesis.speak(u);
    });
    setLeyendo(true);
  };
  return { disponible: !!voz, leyendo, leer, detener };
}

/* ───────────── Menú ───────────── */

const TAMANOS: { k: Texto; n: string }[] = [{ k: 'normal', n: 'Normal' }, { k: 'grande', n: 'Grande' }, { k: 'muy-grande', n: 'Muy grande' }];
const OPCIONES: { k: 'contraste' | 'quieto' | 'subrayar' | 'espaciado'; n: string; d: string }[] = [
  { k: 'contraste', n: 'Alto contraste', d: 'Textos y bordes más marcados.' },
  { k: 'quieto', n: 'Reducir movimiento', d: 'Apaga la lluvia y las animaciones.' },
  { k: 'subrayar', n: 'Subrayar enlaces', d: 'Todos los enlaces se ven subrayados.' },
  { k: 'espaciado', n: 'Más espacio para leer', d: 'Más interlineado y espacio entre letras.' },
];

/** Botón con el ícono universal de accesibilidad y su panel de ajustes (se guardan en este navegador). */
export function MenuAccesibilidad({ arriba, conTexto, className }: { arriba?: boolean; conTexto?: boolean; className?: string }) {
  const [abierto, setAbierto] = useState(false);
  const [p, cambiar] = usePrefs();
  const lector = useLector();
  const id = useId();
  const caja = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAbierto(false); boton.current?.focus(); } };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', tecla);
    requestAnimationFrame(() => caja.current?.querySelector<HTMLElement>('[data-primero]')?.focus());
    return () => { document.removeEventListener('pointerdown', fuera); document.removeEventListener('keydown', tecla); };
  }, [abierto]);

  const activos = (p.texto !== 'normal' ? 1 : 0) + OPCIONES.filter((o) => p[o.k]).length;

  return (
    <div ref={caja} className={cn('relative', className)}>
      <button ref={boton} type="button" aria-expanded={abierto} aria-controls={`${id}-panel`} onClick={() => setAbierto((v) => !v)}
        aria-label={conTexto ? undefined : activos ? `Accesibilidad, ${activos} activos` : 'Accesibilidad'} title="Accesibilidad"
        className="relative inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-full border bg-background/60 px-2.5 text-sm font-medium transition-colors hover:bg-muted">
        <Accessibility className="size-[1.15rem]" aria-hidden />
        {conTexto && <span>Accesibilidad</span>}
        {activos > 0 && <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-acento text-[0.625rem] font-semibold text-acento-foreground">{conTexto ? <>{activos}<span className="sr-only"> activos</span></> : activos}</span>}
      </button>

      {abierto && (
        <div id={`${id}-panel`} role="region" aria-label="Opciones de accesibilidad"
          className={cn('absolute right-0 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border bg-popover p-4 text-popover-foreground shadow-xl',
            arriba ? 'bottom-full mb-2' : 'top-full mt-2')}>
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold">Accesibilidad</p>
            <button type="button" onClick={() => { setAbierto(false); boton.current?.focus(); }} aria-label="Cerrar opciones de accesibilidad"
              className="inline-flex size-9 items-center justify-center rounded-full hover:bg-muted"><X className="size-4" aria-hidden /></button>
          </div>

          <fieldset className="mt-3">
            <legend className="text-sm font-medium">Tamaño del texto</legend>
            <div className="mt-2 grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
              {TAMANOS.map((t, i) => (
                <label key={t.k} className={cn('flex min-h-10 cursor-pointer items-center justify-center rounded-lg px-1 text-center text-sm font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                  p.texto === t.k ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                  <input type="radio" name={`${id}-texto`} value={t.k} checked={p.texto === t.k} onChange={() => cambiar({ texto: t.k })} className="sr-only" {...(i === 0 ? { 'data-primero': true } : {})} />
                  {t.n}
                </label>
              ))}
            </div>
          </fieldset>

          <ul className="mt-3 grid gap-1">
            {OPCIONES.map((o) => (
              <li key={o.k}>
                <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-1.5 hover:bg-muted has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
                  <span className="min-w-0"><span className="block text-sm font-medium">{o.n}</span><span className="block text-xs text-muted-foreground">{o.d}</span></span>
                  <input type="checkbox" role="switch" checked={p[o.k]} onChange={(e) => cambiar({ [o.k]: e.target.checked })} className="peer sr-only" />
                  <span aria-hidden className={cn('relative h-6 w-10 shrink-0 rounded-full border-2 transition-colors', p[o.k] ? 'border-acento bg-acento' : 'border-input bg-background')}>
                    <span className={cn('absolute top-0.5 size-4 rounded-full transition-[left]', p[o.k] ? 'left-[1.125rem] bg-acento-foreground' : 'left-0.5 bg-foreground/70')} />
                  </span>
                </label>
              </li>
            ))}
          </ul>

          {lector.disponible && (
            <button type="button" onClick={lector.leyendo ? lector.detener : lector.leer}
              className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium hover:bg-muted">
              {lector.leyendo ? <><Square className="size-4" aria-hidden />Detener lectura</> : <><Volume2 className="size-4" aria-hidden />Leer en voz alta esta parte</>}
            </button>
          )}

          <div className="mt-3 flex items-center justify-between gap-2 border-t pt-3 text-sm">
            <a href="#accesibilidad" onClick={() => setAbierto(false)} className="font-medium text-acento underline underline-offset-4">Más sobre accesibilidad</a>
            <button type="button" onClick={() => cambiar(BASE)} className="rounded-lg px-2 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">Restablecer</button>
          </div>
          <p className="sr-only" aria-live="polite">{activos ? `${activos} ajustes activos` : ''}</p>
        </div>
      )}
    </div>
  );
}
