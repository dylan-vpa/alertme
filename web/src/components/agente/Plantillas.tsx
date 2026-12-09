// Editor de plantillas por canal: texto con variables, contador contra el límite del canal y vista previa
// en burbuja (WhatsApp, SMS), guion (llamada) o aviso (en la app), con los valores de una zona del plan (las cifras de lluvia salen del clima real al ejecutar).
import { useId, useRef } from 'react';
import { MessageCircle, MessageSquareText, Phone, Smartphone } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Catalogo, CanalFlujo } from './tipos';
import { rellenar, segmentosSms, textoEnCanal } from './api';

export const ICONO_CANAL: Record<CanalFlujo, typeof Phone> = { whatsapp: MessageCircle, sms: MessageSquareText, llamada: Phone, app_interna: Smartphone };

/* Nombre corto de cada dato en los botones; la descripción completa va en el título. */
const CORTO: Record<string, string> = {
  zona: 'Zona', id_zona: 'Código de zona', barrios: 'Barrios', nivel: 'Nivel de riesgo', accion: 'Qué hacer', linea_emergencia: 'Línea 123',
  lluvia_mm_h: 'Lluvia (mm/h)', umbral_mm_h: 'Umbral (mm/h)', viviendas: 'N.º de viviendas', vivienda: 'Vivienda', puntaje: 'Puntaje', medida: 'Medida',
};

export function Contador({ n, max, sms }: { n: number; max: number; sms?: boolean }) {
  const pct = Math.min(100, (100 * n) / max);
  const tono = n > max ? 'bg-red-600' : pct > 85 ? 'bg-amber-600' : 'bg-acento';
  return (
    <div className="flex items-center gap-2 text-xs tabular-nums">
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden><div className={cn('h-full rounded-full', tono)} style={{ width: `${pct}%` }} /></div>
      <span className={cn(n > max ? 'font-semibold text-red-700 dark:text-red-400' : 'text-muted-foreground')}>
        {n} de {max} caracteres{sms ? ` · ${segmentosSms(n)} ${segmentosSms(n) === 1 ? 'SMS' : 'SMS encadenados'}` : ''}{n > max ? ' · se cortaría' : ''}
      </span>
    </div>
  );
}

/** Cómo lo vería quien lo recibe. */
export function Burbuja({ canal, texto }: { canal: CanalFlujo; texto: string }) {
  if (canal === 'llamada') {
    return (
      <div className="rounded-2xl border bg-background p-3 text-sm leading-relaxed">
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Phone className="size-3.5" aria-hidden /> Guion que lee la voz sintética</p>
        <p className="italic">«{texto}»</p>
      </div>
    );
  }
  if (canal === 'app_interna') {
    return (
      <div className="rounded-2xl border border-acento/30 bg-acento/5 p-3 text-sm leading-relaxed">
        <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-acento"><Smartphone className="size-3.5" aria-hidden /> Aviso en AlertMe</p>
        <p>{texto}</p>
      </div>
    );
  }
  const wa = canal === 'whatsapp';
  return (
    <div className={cn('rounded-2xl p-3', wa ? 'bg-[#e9e2d8] dark:bg-[#0c1a17]' : 'bg-muted/60')}>
      <div className={cn('relative ml-auto max-w-[85%] rounded-2xl rounded-tr-sm px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap shadow-xs',
        wa ? 'bg-[#d9fdd3] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]' : 'bg-sky-600 text-white dark:bg-sky-700')}>
        {texto}
        <span className={cn('mt-1 block text-right text-[0.6875rem]', wa ? 'text-[#667781] dark:text-[#8696a0]' : 'text-sky-100')}>ahora</span>
      </div>
      <p className="mt-1.5 text-center text-[0.6875rem] text-muted-foreground">{wa ? 'Así se ve en WhatsApp' : 'Así se ve en el teléfono (SMS)'}</p>
    </div>
  );
}

export function EditorPlantilla({ canal, valor, alCambiar, catalogo, ejemplo }: {
  canal: CanalFlujo; valor: string; alCambiar: (v: string) => void; catalogo: Catalogo; ejemplo: Record<string, string> | null;
}) {
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const cf = catalogo.canales[canal];
  const final = textoEnCanal(canal, ejemplo ? rellenar(valor, ejemplo) : valor);
  const desconocidas = [...valor.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]).filter((v) => !(v in catalogo.variables));
  const insertar = (v: string) => {
    const el = ref.current;
    const ini = el?.selectionStart ?? valor.length, fin = el?.selectionEnd ?? valor.length;
    const nuevo = `${valor.slice(0, ini)}{${v}}${valor.slice(fin)}`;
    alCambiar(nuevo);
    requestAnimationFrame(() => { el?.focus(); const p = ini + v.length + 2; el?.setSelectionRange(p, p); });
  };
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-sm font-medium">Texto del mensaje</label>
        <textarea id={id} ref={ref} value={valor} onChange={(e) => alCambiar(e.target.value)} rows={5}
          aria-describedby={`${id}-ayuda ${id}-cuenta`} aria-invalid={final.length > cf.max || desconocidas.length > 0}
          className="w-full resize-y rounded-xl border border-input bg-transparent px-3 py-2 text-sm leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-red-600 dark:bg-input/30" />
        <div id={`${id}-cuenta`}><Contador n={final.length} max={cf.max} sms={canal === 'sms'} /></div>
        {desconocidas.length > 0 && <p role="alert" className="text-xs text-red-700 dark:text-red-400">Estas variables no existen: {desconocidas.map((v) => `{${v}}`).join(', ')}.</p>}
        <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">{cf.nota ?? 'El texto se envía tal cual, con los datos de cada zona en lugar de las variables.'} El contador usa los datos de {ejemplo?.zona ?? 'la zona de ejemplo'}.</p>
      </div>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1 text-sm font-medium">Insertar un dato</legend>
        <div className="flex flex-wrap gap-1.5">
          {Object.entries(catalogo.variables).map(([v, d]) => (
            <button key={v} type="button" onClick={() => insertar(v)} title={d}
              className="rounded-full border bg-background px-2.5 py-1 text-xs hover:border-acento hover:text-acento">
              {CORTO[v] ?? d.split(' (')[0]}<span className="sr-only"> (inserta {`{${v}}`})</span>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-1.5">
        <p className="text-sm font-medium">Vista previa</p>
        <Burbuja canal={canal} texto={final.length > cf.max ? `${final.slice(0, cf.max - 1).trimEnd()}…` : final} />
      </div>
    </div>
  );
}
