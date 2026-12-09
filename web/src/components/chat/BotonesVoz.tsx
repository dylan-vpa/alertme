import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, Volume2 } from 'lucide-react';
import type { Rol } from '@/lib/types';
import { aWav16k, empezarGrabacion, hablar, puedeGrabar, transcribir, useEstadoVoz, type Grabacion, type UsoVoz } from '@/lib/voz';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';

/** Botón deshabilitado con explicación: el tooltip va en un span porque un botón deshabilitado no recibe el puntero. */
function ConAyuda({ ayuda, children }: { ayuda: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild><span tabIndex={0} className="inline-flex">{children}</span></TooltipTrigger>
      <TooltipContent className="max-w-72">{ayuda}</TooltipContent>
    </Tooltip>
  );
}

/** Micrófono del chat: graba, envía a Whisper (QVAC) y pone el texto en el campo. */
export function BotonMicrofono({ rol, alTexto, deshabilitado }: { rol: Rol; alTexto: (t: string) => void; deshabilitado?: boolean }) {
  const estado = useEstadoVoz(rol);
  const [fase, setFase] = useState<'libre' | 'grabando' | 'procesando'>('libre');
  const [aviso, setAviso] = useState<string | null>(null);
  const g = useRef<Grabacion | null>(null);
  useEffect(() => () => g.current?.cancelar(), []);
  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 6000); return () => clearTimeout(t); }, [aviso]);

  const terminar = async () => {
    const grab = g.current; g.current = null;
    if (!grab) return;
    setFase('procesando');
    try {
      const wav = await aWav16k(await grab.detener());
      const t = await transcribir(wav, rol);
      if (t) alTexto(t); else setAviso('No se entendió el audio. Intente de nuevo.');
    } catch (e) { setAviso(e instanceof Error ? e.message : 'No se pudo transcribir.'); }
    finally { setFase('libre'); }
  };
  const empezar = async () => {
    setAviso(null);
    try { g.current = await empezarGrabacion(45, () => void terminar()); setFase('grabando'); }
    catch { setAviso('No hay permiso para usar el micrófono.'); }
  };

  if (!estado || !puedeGrabar()) return null;
  if (!estado.transcribir.disponible) {
    return (
      <ConAyuda ayuda={`Dictar por voz no está disponible: ${estado.transcribir.motivo ?? ''}`}>
        <Button type="button" size="icon" variant="ghost" disabled aria-label="Dictar por voz (no disponible)"><Mic /></Button>
      </ConAyuda>
    );
  }
  return (
    <div className="relative">
      {aviso && <p role="status" className="absolute right-0 bottom-full mb-2 w-60 rounded-lg border bg-popover p-2 text-xs shadow-md">{aviso}</p>}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" size="icon" variant={fase === 'grabando' ? 'destructive' : 'ghost'} disabled={deshabilitado || fase === 'procesando'}
            onClick={fase === 'grabando' ? () => void terminar() : () => void empezar()}
            aria-label={fase === 'grabando' ? 'Terminar de grabar y transcribir' : fase === 'procesando' ? 'Transcribiendo' : 'Dictar por voz'}
            aria-pressed={fase === 'grabando'}
            className={cn(fase === 'grabando' && 'animate-pulso')}>
            {fase === 'procesando' ? <Loader2 className="animate-spin" /> : fase === 'grabando' ? <Square className="size-3.5 fill-current" /> : <Mic />}
          </Button>
        </TooltipTrigger>
        <TooltipContent className="max-w-72">
          {fase === 'grabando' ? 'Grabando… toque para terminar (máx. 45 s).' : `Dictar por voz con IA local (${estado.transcribir.modelo}). El audio no se guarda.`}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

/** «Escuchar»: lee el texto con TTS local (QVAC). En alertas y notificaciones es la vista previa local del audio de una llamada. */
export function BotonEscuchar({ rol, texto, uso = 'chat', className }: { rol: Rol; texto: string; uso?: UsoVoz; className?: string }) {
  const estado = useEstadoVoz(rol);
  const [fase, setFase] = useState<'libre' | 'cargando' | 'sonando'>('libre');
  const [error, setError] = useState<string | null>(null);
  const parar = useRef<(() => void) | null>(null);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => { parar.current?.(); ctl.current?.abort(); }, []);
  const llamada = uso !== 'chat';
  const nota = llamada ? estado?.nota_llamadas : null;

  if (!estado || !texto.trim()) return null;
  const boton = (
    <Button type="button" size="sm" variant="ghost" className={cn('h-7 px-2 text-xs', className)} disabled={!estado.hablar.disponible || fase === 'cargando'}
      aria-label={fase === 'sonando' ? 'Detener la lectura' : llamada ? 'Escuchar la vista previa del audio de la llamada (voz sintética local)' : 'Escuchar la respuesta (voz sintética)'}
      onClick={async () => {
        if (fase === 'sonando') { parar.current?.(); return; }
        setError(null); setFase('cargando');
        ctl.current = new AbortController();
        try {
          parar.current = await hablar(texto, rol, uso, () => { parar.current = null; setFase('libre'); }, ctl.current.signal);
          setFase('sonando');
        } catch (e) { setFase('libre'); if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : 'No se pudo generar el audio.'); }
      }}>
      {fase === 'cargando' ? <Loader2 className="animate-spin" /> : fase === 'sonando' ? <Square className="size-3 fill-current" /> : <Volume2 />}
      {fase === 'sonando' ? 'Detener' : 'Escuchar'}
    </Button>
  );
  if (!estado.hablar.disponible) return <ConAyuda ayuda={`Escuchar no está disponible: ${estado.hablar.motivo ?? ''}`}>{boton}</ConAyuda>;
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      {nota ? <Tooltip><TooltipTrigger asChild>{boton}</TooltipTrigger><TooltipContent className="max-w-72">{nota}</TooltipContent></Tooltip> : boton}
      {/* Licencia del modelo de voz (OpenRAIL-M): avisar que el audio lo genera una máquina. */}
      {fase === 'sonando' && !llamada && <span className="text-[0.6875rem] text-muted-foreground">Voz sintética generada por IA local</span>}
      {llamada && fase !== 'libre' && nota && <span className="text-[0.6875rem] text-muted-foreground">{nota} Voz sintética generada por IA local.</span>}
      {error && <span role="status" className="text-[0.6875rem] text-red-700">{error}</span>}
    </span>
  );
}
