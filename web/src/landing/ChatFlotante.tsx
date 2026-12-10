// Chat de la página pública, en la esquina: el mismo agente ciudadano de WhatsApp y SMS (/api/publico/chat).
// Texto y voz. La voz se procesa en el servidor con los modelos locales (QVAC): nada va a servicios de voz de la nube.
// No pide cuenta ni datos; la conversación vive 2 horas en memoria del servidor, atada a una sesión al azar
// (un reporte que la persona termine sí queda radicado, igual que por WhatsApp).
import { useEffect, useRef, useState } from 'react';
import { Loader2, MessageCircle, Mic, Send, Square, Volume2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { aWav16k, empezarGrabacion, hablar, leerEstadoVoz, puedeGrabar, transcribir, type EstadoVoz, type Grabacion } from '@/lib/voz';
import { sinMovimiento } from './accesibilidad';

interface Mensaje { id: number; de: 'yo' | 'agente'; texto: string; porVoz?: boolean; accion?: 'alertas' | 'reportar' }

const BIENVENIDA = 'Hola, soy AlertMe. Puedo decirle el riesgo de su barrio o dirección, si hay alerta por lluvia, qué hacer en una emergencia, o ayudarle a reportar un caso. Escríbame o use el micrófono.';
const ATAJOS = ['¿Hay alerta hoy?', 'Riesgo de mi barrio', 'Reportar un caso', '¿Qué hago en una inundación?'];
const CLAVE = 'alertme-chat-sesion';

function sesion(): string {
  try {
    let s = sessionStorage.getItem(CLAVE);
    if (!s) { s = crypto.randomUUID(); sessionStorage.setItem(CLAVE, s); }
    return s;
  } catch { return `sin-almacen-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`; }
}

/** Texto del agente (formato de WhatsApp): *negrita* y saltos de línea. */
function Texto({ t }: { t: string }) {
  return (
    <>
      {t.split('\n').map((linea, i) => (
        <span key={i} className="block min-h-[0.5em]">
          {linea.split(/(\*[^*\n]+\*)/g).map((p, j) => (/^\*[^*]+\*$/.test(p) ? <b key={j} className="font-semibold">{p.slice(1, -1)}</b> : p))}
        </span>
      ))}
    </>
  );
}

export default function ChatFlotante() {
  const [abierto, setAbierto] = useState(false);
  const [mensajes, setMensajes] = useState<Mensaje[]>([{ id: 0, de: 'agente', texto: BIENVENIDA }]);
  const [texto, setTexto] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [fase, setFase] = useState<'libre' | 'grabando' | 'procesando'>('libre');
  const [voz, setVoz] = useState<EstadoVoz | null>(null);
  const [sonando, setSonando] = useState<number | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const n = useRef(1);
  const fin = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const grab = useRef<Grabacion | null>(null);
  const parar = useRef<(() => void) | null>(null);

  // El estado de la voz se pide solo al abrir el chat por primera vez.
  useEffect(() => { if (abierto && !voz) leerEstadoVoz('publico').then(setVoz).catch(() => {}); }, [abierto, voz]);
  useEffect(() => { if (abierto) fin.current?.scrollIntoView({ behavior: sinMovimiento() ? 'auto' : 'smooth', block: 'end' }); }, [mensajes, ocupado, abierto]);
  useEffect(() => { if (abierto) campo.current?.focus({ preventScroll: true }); }, [abierto]);
  useEffect(() => () => { grab.current?.cancelar(); parar.current?.(); }, []);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 6000); return () => clearTimeout(t); }, [aviso]);
  useEffect(() => {
    if (!abierto) return;
    const f = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [abierto]);

  const escuchar = async (m: Mensaje) => {
    parar.current?.(); parar.current = null;
    if (sonando === m.id) { setSonando(null); return; }
    setSonando(m.id);
    try { parar.current = await hablar(m.texto.replace(/[*•]/g, ''), 'publico', 'chat', () => { setSonando((s) => (s === m.id ? null : s)); parar.current = null; }); }
    catch (e) { setSonando(null); setAviso(e instanceof Error ? e.message : 'No se pudo leer en voz alta.'); }
  };

  const enviar = async (crudo: string, porVoz = false) => {
    const t = crudo.trim();
    if (!t || ocupado) return;
    setTexto(''); setAviso(null);
    setMensajes((l) => [...l, { id: n.current++, de: 'yo', texto: t, porVoz }]);
    setOcupado(true);
    try {
      const r = await fetch('/api/publico/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texto: t, sesion: sesion() }) });
      const j = await r.json().catch(() => ({})) as { texto?: string; error?: string; accion?: Mensaje['accion'] };
      if (!r.ok || !j.texto) throw new Error(j.error ?? 'No pude responder. Intente de nuevo.');
      const m: Mensaje = { id: n.current++, de: 'agente', texto: j.texto, accion: j.accion };
      setMensajes((l) => [...l, m]);
      // Si preguntó hablando, la respuesta también se lee en voz alta.
      if (porVoz && voz?.hablar.disponible) void escuchar(m);
    } catch (e) {
      setMensajes((l) => [...l, { id: n.current++, de: 'agente', texto: `${e instanceof Error ? e.message : 'No pude responder.'} Si hay peligro, llame al 123.` }]);
    } finally { setOcupado(false); }
  };

  const terminarGrabacion = async () => {
    const g = grab.current; grab.current = null;
    if (!g) return;
    setFase('procesando');
    try {
      const dicho = await transcribir(await aWav16k(await g.detener()), 'publico');
      if (/[a-záéíóúñ0-9]{2}/i.test(dicho ?? '')) await enviar(dicho, true); else setAviso('No se entendió el audio. Intente de nuevo.');
    } catch (e) { setAviso(e instanceof Error ? e.message : 'No se pudo transcribir.'); }
    finally { setFase('libre'); }
  };
  const grabar = async () => {
    setAviso(null); parar.current?.();
    try { grab.current = await empezarGrabacion(30, () => void terminarGrabacion()); setFase('grabando'); }
    catch { setAviso('No hay permiso para usar el micrófono.'); }
  };

  const ir = (id: string) => {
    setAbierto(false);
    document.getElementById(id)?.scrollIntoView({ behavior: sinMovimiento() ? 'auto' : 'smooth', block: 'start' });
  };

  const conMicro = puedeGrabar() && !!voz?.transcribir.disponible;
  const conLectura = !!voz?.hablar.disponible;

  return (
    <div className="fixed right-3 bottom-3 z-40 flex flex-col items-end gap-3 sm:right-5 sm:bottom-5">
      {abierto && (
        <section role="dialog" aria-label="Chat con AlertMe"
          className="flex h-[min(34rem,calc(100svh-6.5rem))] w-[min(23.5rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-3xl border bg-background shadow-[0_24px_60px_-16px_rgb(10_22_40/0.45)]">
          <header className="flex items-center gap-3 bg-[#0a1628] px-4 py-3 text-white">
            <span className="flex size-9 items-center justify-center rounded-full bg-white/10"><MessageCircle className="size-5" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-tight">AlertMe</p>
              <p className="truncate text-xs text-white/70">Asistente de Gestión del Riesgo</p>
            </div>
            <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar el chat" className="flex size-9 items-center justify-center rounded-full hover:bg-white/10"><X className="size-5" aria-hidden /></button>
          </header>

          <div className="flex-1 space-y-2.5 overflow-y-auto overscroll-contain bg-muted/40 px-3 py-4" aria-live="polite">
            {mensajes.map((m) => (
              <div key={m.id} className={cn('flex', m.de === 'yo' ? 'justify-end' : 'justify-start')}>
                <div className={cn('max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[0.9375rem] leading-snug shadow-sm',
                  m.de === 'yo' ? 'rounded-br-md bg-acento text-acento-foreground' : 'rounded-bl-md border bg-background')}>
                  {m.porVoz && <Mic className="mr-1 inline size-3.5 opacity-80" aria-label="Mensaje dictado" />}
                  <Texto t={m.texto} />
                  {m.accion === 'alertas' && <button type="button" onClick={() => ir('alertas')} className="mt-2 inline-flex min-h-9 items-center rounded-full bg-foreground px-3.5 text-sm font-medium text-background">Ir al formulario de alertas</button>}
                  {m.accion === 'reportar' && <button type="button" onClick={() => void enviar('REPORTAR')} className="mt-2 inline-flex min-h-9 items-center rounded-full bg-foreground px-3.5 text-sm font-medium text-background">Reportar aquí</button>}
                  {m.de === 'agente' && conLectura && (
                    <button type="button" onClick={() => void escuchar(m)} aria-label={sonando === m.id ? 'Detener la lectura' : 'Escuchar este mensaje'}
                      className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                      {sonando === m.id ? <Square className="size-3 fill-current" aria-hidden /> : <Volume2 className="size-3.5" aria-hidden />}{sonando === m.id ? 'Detener' : 'Escuchar'}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {ocupado && (
              <div className="flex justify-start" role="status" aria-label="AlertMe está escribiendo">
                <div className="flex items-center gap-1 rounded-2xl rounded-bl-md border bg-background px-4 py-3.5">
                  {[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-bounce rounded-full bg-muted-foreground/70 motion-reduce:animate-none" style={{ animationDelay: `${i * 0.15}s` }} />)}
                </div>
              </div>
            )}
            {mensajes.length === 1 && !ocupado && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {ATAJOS.map((a) => <button key={a} type="button" onClick={() => void enviar(a)} className="rounded-full border bg-background px-3 py-1.5 text-sm hover:bg-muted">{a}</button>)}
              </div>
            )}
            <div ref={fin} />
          </div>

          {aviso && <p role="status" className="border-t bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100">{aviso}</p>}
          <form onSubmit={(e) => { e.preventDefault(); void enviar(texto); }} className="flex items-center gap-2 border-t bg-background p-2.5">
            <input ref={campo} value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={500} enterKeyHint="send" aria-label="Escriba su mensaje"
              placeholder={fase === 'grabando' ? 'Grabando… toque para enviar' : fase === 'procesando' ? 'Transcribiendo…' : 'Escriba su mensaje'}
              disabled={fase !== 'libre'} className="h-11 min-w-0 flex-1 rounded-full border bg-muted/50 px-4 text-[0.9375rem] outline-none focus-visible:ring-2 focus-visible:ring-acento/60 disabled:opacity-70" />
            {conMicro && !texto.trim() ? (
              <button type="button" disabled={ocupado || fase === 'procesando'} onClick={fase === 'grabando' ? () => void terminarGrabacion() : () => void grabar()}
                aria-label={fase === 'grabando' ? 'Terminar de grabar y enviar' : fase === 'procesando' ? 'Transcribiendo' : 'Hablar'}
                className={cn('flex size-11 shrink-0 items-center justify-center rounded-full text-white transition-colors disabled:opacity-60', fase === 'grabando' ? 'animate-pulse bg-red-600 motion-reduce:animate-none' : 'bg-acento text-acento-foreground')}>
                {fase === 'procesando' ? <Loader2 className="size-5 animate-spin" aria-hidden /> : fase === 'grabando' ? <Square className="size-4 fill-current" aria-hidden /> : <Mic className="size-5" aria-hidden />}
              </button>
            ) : (
              <button type="submit" disabled={ocupado || !texto.trim()} aria-label="Enviar" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-acento text-acento-foreground disabled:opacity-50">
                <Send className="size-5" aria-hidden />
              </button>
            )}
          </form>
          <p className="bg-background px-4 pb-2.5 text-center text-[0.6875rem] text-muted-foreground">No pedimos sus datos. Si hay peligro, llame al <a href="tel:123" className="font-semibold underline">123</a>.</p>
        </section>
      )}
      <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto} aria-label={abierto ? 'Cerrar el chat' : 'Abrir el chat con AlertMe'}
        className="flex h-14 items-center gap-2 rounded-full bg-acento px-5 font-semibold text-acento-foreground shadow-[0_12px_30px_-8px_rgb(10_22_40/0.5)] transition-transform hover:scale-[1.03] active:scale-95">
        {abierto ? <X className="size-6" aria-hidden /> : <><MessageCircle className="size-6" aria-hidden /><span className="hidden sm:inline">¿Le ayudo?</span></>}
      </button>
    </div>
  );
}
