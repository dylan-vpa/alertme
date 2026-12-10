// Consola para probar el agente ciudadano (solo Prevención): escribe como si fuera un SMS o un WhatsApp, o marca una
// opción del menú de la llamada, y muestra lo que respondería. No envía nada a nadie.
import { useEffect, useRef, useState } from 'react';
import { Loader2, Send, Volume2 } from 'lucide-react';
import type { PropsPanel } from '@/lib/paneles';
import { cn } from '@/lib/utils';
import { campanas, CANALES_CAMPANA, NOMBRE_CANAL, type CanalCampana, type RespuestaAgente } from '@/lib/campanas';
import { Button } from '../ui/button';
import { Burbuja, ICONO_CANAL } from '../agente/Plantillas';

const ORIGEN: Record<RespuestaAgente['origen'], string> = { reglas: 'Reglas fijas', fabric: 'QVAC Fabric', qvac_local: 'IA local (QVAC)' };
const EJEMPLOS = ['Hola', 'Se está entrando el agua a la casa, ¿qué hago?', '¿Estoy en riesgo?', 'ALERTA', '¿Qué dice la Ley 1523 sobre la gestión del riesgo?'];
const TECLAS = ['1', '2', '3', '4', '9'];

interface Turno { de: 'persona' | 'agente'; texto: string; r?: RespuestaAgente }

export function PanelAgenteCiudadano(_: PropsPanel) {
  const [canal, setCanal] = useState<CanalCampana>('whatsapp');
  const [barrio, setBarrio] = useState('');
  const [barrios, setBarrios] = useState<string[]>([]);
  const [texto, setTexto] = useState('');
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(() => { campanas.barrios().then((xs) => setBarrios(xs.map((x) => x.nombre))).catch(() => setBarrios([])); }, []);
  useEffect(() => { setTurnos([]); setError(null); }, [canal]);

  const preguntar = async (entrada: { texto?: string; digito?: string }) => {
    setOcupado(true); setError(null);
    setTurnos((t) => [...t, { de: 'persona', texto: entrada.digito ? `Marca ${entrada.digito}` : entrada.texto! }]);
    try {
      const r = await campanas.probar({ canal, ...entrada, ...(barrio ? { barrio } : {}) });
      setTurnos((t) => [...t, { de: 'agente', texto: r.texto, r }]);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setOcupado(false); }
  };
  const escuchar = async (t: string) => {
    setError(null);
    const r = await fetch('/api/voz/hablar', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Rol': 'funcionario' }, body: JSON.stringify({ texto: t, uso: 'alerta' }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); setError(j.motivo ?? j.error ?? 'La voz local no está disponible.'); return; }
    audio.current?.pause();
    audio.current = new Audio(URL.createObjectURL(await r.blob()));
    void audio.current.play();
  };

  return (
    <div className="grid gap-3 p-4">
      <p className="text-sm text-muted-foreground">Así responde AlertMe a la ciudadanía por SMS, WhatsApp y llamada. Primero usa reglas fijas (emergencia, qué hacer, riesgo y alerta del barrio); lo demás lo contesta la IA solo con información pública. Esta prueba no envía nada.</p>
      <div role="tablist" aria-label="Canal" className="flex gap-1 rounded-xl bg-muted p-1">
        {CANALES_CAMPANA.map((c) => {
          const I = ICONO_CANAL[c];
          return (
            <button key={c} role="tab" aria-selected={canal === c} onClick={() => setCanal(c)}
              className={cn('flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-sm', canal === c ? 'bg-background font-medium shadow-xs' : 'text-muted-foreground')}>
              <I className="size-3.5" aria-hidden /> {NOMBRE_CANAL[c]}
            </button>
          );
        })}
      </div>
      <label className="grid gap-1 text-sm font-medium">Barrio con el que se inscribió (opcional)
        <select value={barrio} onChange={(e) => setBarrio(e.target.value)} className="h-9 rounded-lg border bg-background px-2 font-normal">
          <option value="">Sin inscripción</option>
          {barrios.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      </label>
      <div className="grid max-h-[28rem] gap-2 overflow-auto rounded-2xl border p-3" aria-live="polite">
        {!turnos.length && <p className="text-sm text-muted-foreground">{canal === 'llamada' ? 'Marque una opción del menú (o 9 para oírlo).' : 'Escriba un mensaje o use un ejemplo.'}</p>}
        {turnos.map((t, i) => t.de === 'persona'
          ? <p key={i} className="max-w-[80%] justify-self-start rounded-2xl rounded-tl-sm bg-muted px-3 py-1.5 text-sm">{t.texto}</p>
          : (
            <div key={i} className="grid gap-1">
              <Burbuja canal={canal} texto={t.texto} />
              <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {ORIGEN[t.r!.origen]} · {t.r!.intencion} · {(t.r!.ms / 1000).toFixed(1)} s{t.r!.caracteres ? ` · ${t.r!.caracteres} caracteres` : ''}
                {canal === 'llamada' && <Button size="xs" variant="outline" onClick={() => void escuchar(t.texto)}><Volume2 /> Escuchar con la voz local</Button>}
              </p>
            </div>
          ))}
        {ocupado && <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Respondiendo…</p>}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {canal === 'llamada' ? (
        <div className="flex flex-wrap gap-2" aria-label="Teclado de la llamada">
          {TECLAS.map((k) => <Button key={k} variant="outline" disabled={ocupado} onClick={() => void preguntar({ digito: k })}>Marcar {k}</Button>)}
        </div>
      ) : (
        <>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (texto.trim()) { void preguntar({ texto }); setTexto(''); } }}>
            <input value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Mensaje de prueba" placeholder={`Mensaje por ${NOMBRE_CANAL[canal]}…`} className="h-9 flex-1 rounded-lg border bg-background px-3 text-sm" maxLength={500} />
            <Button type="submit" disabled={ocupado || !texto.trim()}><Send /> Enviar prueba</Button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {EJEMPLOS.map((x) => <button key={x} type="button" disabled={ocupado} onClick={() => void preguntar({ texto: x })} className="rounded-full border px-2.5 py-0.5 text-xs hover:bg-muted">{x}</button>)}
          </div>
        </>
      )}
    </div>
  );
}
