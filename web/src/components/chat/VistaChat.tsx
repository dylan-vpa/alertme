import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { motion } from 'motion/react';
import { ArrowUp, CloudRain, FileText, Map as MapaIcono, RotateCcw, Sparkles, Square, Target, TrendingDown, Waves } from 'lucide-react';
import type { Datos } from '@/App';
import type { Agregado, Nivel, Rol } from '@/lib/types';
import { crearTransporte, listaFuentes, normalizarTarjeta, type Accion, type BBox, type ChatMetadata, type MensajeChat } from '@/lib/chat';
import { NIVEL } from '@/lib/dominio';
import { Conversation, ConversationContent, ConversationScrollButton } from '../ai-elements/conversation';
import { Message, MessageContent, MessageResponse } from '../ai-elements/message';
import { Shimmer } from '../ai-elements/shimmer';
import { Suggestion, Suggestions } from '../ai-elements/suggestion';
import { Alert, AlertDescription } from '../ui/alert';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Skeleton } from '../ui/skeleton';
import { Textarea } from '../ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip';
import { Mapa } from '../Mapa';
import { MarcaNivel } from '../ui/nivel';
import { TarjetaChat, type ContextoTarjeta } from './Tarjetas';

const SUGERENCIAS = [
  { texto: 'Muéstrame las zonas de inundación', Icono: Waves, ayuda: 'Filtra el mapa y lista las zonas' },
  { texto: '¿Por qué INM-00352 es crítico?', Icono: Target, ayuda: 'Explica el puntaje de un inmueble', soloFuncionario: true },
  { texto: 'Plan para San Isidro', Icono: MapaIcono, ayuda: 'Medidas, costo y orden de la zona' },
  { texto: '¿Cómo vamos con la meta?', Icono: TrendingDown, ayuda: 'Críticos antes y después del plan' },
];
const EXTRA = '¿Qué pasa si llueve 47 mm?';
const EXTRA2 = '¿Hasta dónde llega si se desborda San Isidro?';

// Vista pública: color de la zona según la proporción de sus inmuebles en nivel crítico.
const nivelZona = (a: Agregado): Nivel => {
  const p = a.por_nivel.critico / (a.inmuebles || 1);
  return p >= 0.2 ? 'critico' : p >= 0.1 ? 'alto' : p >= 0.05 ? 'medio' : 'bajo';
};

function bboxDe(fc: GeoJSON.FeatureCollection | null, ids?: string[]): BBox | undefined {
  if (!fc) return;
  let b: BBox | undefined;
  for (const f of fc.features) {
    if (f.properties?.elemento !== 'zona' || (ids && !ids.includes(f.properties?.id_zona))) continue;
    const g = f.geometry;
    const pts = g.type === 'Polygon' ? g.coordinates.flat() : g.type === 'MultiPolygon' ? g.coordinates.flat(2) : [];
    for (const [x, y] of pts as [number, number][]) b = b ? [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)] : [x, y, x, y];
  }
  return b;
}

export function VistaChat({ rol, d, alInmueble }: { rol: Rol; d: Datos; alInmueble?: (id: string) => void }) {
  /* ---------- estado del mapa controlado por el chat ---------- */
  const [encuadre, setEncuadre] = useState<{ bbox?: BBox; centro?: [number, number]; zoom?: number; n: number } | null>(null);
  const [amenaza, setAmenaza] = useState<string | null>(null);
  const [resaltadas, setResaltadas] = useState<string[]>([]);
  const [enAlerta, setEnAlerta] = useState<string[]>([]);
  const [foco, setFoco] = useState<string | null>(null);
  const [prop, setProp] = useState<{ geojson: GeoJSON.FeatureCollection; n: number } | null>(null);
  const contador = useRef(0);
  const rolRef = useRef(rol); rolRef.current = rol;
  const zonasRef = useRef(d.zonas); zonasRef.current = d.zonas;

  const aplicar = useCallback((a: Accion) => {
    const enc = (e: Omit<NonNullable<typeof encuadre>, 'n'>) => setEncuadre({ ...e, n: ++contador.current });
    if (a?.tipo !== 'propagacion') setProp(null);
    switch (a?.tipo) {
      case 'filtrar':
        setAmenaza(a.amenaza && a.amenaza !== 'todas' ? a.amenaza : null); setResaltadas(a.zonas ?? []); setEnAlerta([]); setFoco(null);
        enc({ bbox: a.bbox ?? bboxDe(zonasRef.current, a.zonas?.length ? a.zonas : undefined) });
        break;
      case 'inmueble':
        setFoco(a.id); setEnAlerta([]);
        enc({ centro: [a.lon, a.lat], zoom: 16 });
        break;
      case 'zona':
        setResaltadas([a.id_zona]); setFoco(null);
        enc({ bbox: a.bbox ?? bboxDe(zonasRef.current, [a.id_zona]) });
        break;
      case 'lluvia':
        setEnAlerta(a.zonas_en_alerta ?? []); setResaltadas([]); setFoco(null); setAmenaza(null);
        enc({ bbox: bboxDe(zonasRef.current, a.zonas_en_alerta?.length ? a.zonas_en_alerta : undefined) });
        break;
      case 'propagacion': {
        // En consulta pública no se pintan viviendas individuales aunque vinieran en el geojson.
        const fc = a.geojson ?? { type: 'FeatureCollection', features: [] };
        const geojson = rolRef.current === 'funcionario' ? fc : { ...fc, features: fc.features.filter((f) => f.geometry?.type !== 'Point' || /origen/i.test(String(f.properties?.tipo ?? '')) && !f.properties?.id_inmueble && !f.properties?.id) };
        setProp({ geojson, n: ++contador.current });
        setResaltadas([a.id_zona]); setEnAlerta([]); setFoco(null); setAmenaza(null);
        enc({ bbox: a.bbox ?? bboxDe(zonasRef.current, [a.id_zona]) });
        break;
      }
      case 'general':
        setAmenaza(null); setResaltadas([]); setEnAlerta([]); setFoco(null);
        enc({ bbox: bboxDe(zonasRef.current) });
        break;
    }
  }, []);

  /* ---------- chat ---------- */
  const transporte = useMemo(() => crearTransporte(() => rolRef.current), []);
  const { messages, sendMessage, status, stop, error, regenerate, setMessages } = useChat<MensajeChat>({
    transport: transporte,
    onData: (p) => { if (p.type === 'data-accion') aplicar(p.data as Accion); },
  });
  const [entrada, setEntrada] = useState('');
  const ocupado = status === 'submitted' || status === 'streaming';

  // Cambiar de rol borra la conversación (en público no puede quedar ningún dato de inmuebles en pantalla).
  useEffect(() => {
    stop(); setMessages([]); aplicar({ tipo: 'general' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rol]);

  const enviar = (texto: string) => {
    const t = texto.trim();
    if (!t || ocupado) return;
    sendMessage({ text: t });
    setEntrada('');
  };

  const ctx: ContextoTarjeta = { rol, alAccion: aplicar, alInmueble: rol === 'funcionario' ? alInmueble : undefined, alPreguntar: enviar };

  /* ---------- datos del mapa ---------- */
  const publico = rol === 'publico';
  const inmuebles = useMemo(() => (publico ? undefined : d.inmuebles.filter((x) => !amenaza || x.tipo_amenaza === amenaza)), [publico, d.inmuebles, amenaza]);
  const coloresZona = useMemo(() => (publico ? Object.fromEntries(d.agregadosZona.map((a) => [a.clave, NIVEL[nivelZona(a)].color])) : undefined), [publico, d.agregadosZona]);

  const ultimo = messages[messages.length - 1];
  const esperandoTexto = ocupado && (ultimo?.role === 'user' || !ultimo?.parts.some((p) => p.type === 'text' && p.text));

  return (
    <div className="absolute inset-0 flex flex-col md:grid md:grid-cols-[45%_minmax(0,1fr)] lg:grid-cols-[420px_minmax(0,1fr)] xl:grid-cols-[460px_minmax(0,1fr)]">
      {/* Mapa: arriba en móvil, a la derecha en tablet y escritorio */}
      <div className="relative h-[38dvh] shrink-0 border-b md:order-last md:h-auto md:border-b-0">
        <Mapa
          zonas={d.zonas}
          inmuebles={inmuebles}
          coloresZona={coloresZona}
          zonasAlerta={enAlerta}
          colorAlerta="#dc2626"
          zonasResaltadas={resaltadas}
          seleccionado={foco}
          seguirSeleccion={false}
          encuadre={encuadre}
          pulsoCriticos={!publico}
          propagacion={prop}
          rellenoIzquierdo={40}
          alInmueble={publico ? undefined : alInmueble}
        />
        <LeyendaMapa publico={publico} lluvia={enAlerta.length > 0} />
      </div>

      {/* Chat */}
      <section className="flex min-h-0 flex-1 flex-col border-r bg-background md:h-full" aria-label="Asistente">
        <Conversation className="min-h-0 flex-1">
          <ConversationContent className="gap-6 px-4 py-5 sm:px-5">
            {messages.length === 0 ? (
              <Bienvenida rol={rol} alElegir={enviar} />
            ) : (
              messages.map((m, i) => (
                <motion.div key={m.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
                  <Message from={m.role}>
                    <MessageContent>
                      {m.parts.map((p, k) => {
                        if (p.type === 'text') return p.text ? <MessageResponse key={k}>{p.text}</MessageResponse> : null;
                        if (p.type === 'data-tarjeta') { const t = normalizarTarjeta(p.data); return t ? <TarjetaChat key={k} t={t} ctx={ctx} /> : null; }
                        if (p.type === 'data-fuentes') {
                          const fs = listaFuentes(p.data);
                          return fs.length ? (
                            <div key={k} className="flex flex-wrap gap-1.5">
                              {fs.map((f) => (
                                <Tooltip key={f.n}>
                                  <TooltipTrigger asChild><Badge variant="secondary" tabIndex={0} className="max-w-full font-normal"><FileText /> <span className="truncate">[{f.n}] {f.fuente}</span></Badge></TooltipTrigger>
                                  {f.extracto && <TooltipContent className="max-w-72">{f.extracto}</TooltipContent>}
                                </Tooltip>
                              ))}
                            </div>
                          ) : null;
                        }
                        return null;
                      })}
                      {m.role === 'assistant' && i === messages.length - 1 && esperandoTexto && <Esperando />}
                      {m.role === 'assistant' && m.metadata?.origen && !(ocupado && i === messages.length - 1) && <ChipOrigen meta={m.metadata} />}
                    </MessageContent>
                  </Message>
                </motion.div>
              ))
            )}
            {esperandoTexto && ultimo?.role === 'user' && (
              <Message from="assistant"><MessageContent><Esperando /></MessageContent></Message>
            )}
            {error && (
              <Alert variant="destructive">
                <AlertDescription className="flex items-center justify-between gap-3">
                  No se pudo completar la respuesta.
                  <Button size="sm" variant="outline" onClick={() => regenerate()}><RotateCcw /> Reintentar</Button>
                </AlertDescription>
              </Alert>
            )}
          </ConversationContent>
          <ConversationScrollButton aria-label="Ir al final" />
        </Conversation>

        <div className="border-t bg-background p-3 sm:p-4">
          {messages.length > 0 && !ocupado && (
            <Suggestions className="mb-2.5">
              {[EXTRA, EXTRA2, ...SUGERENCIAS.filter((s) => !s.soloFuncionario || rol === 'funcionario').map((s) => s.texto)].map((s) => (
                <Suggestion key={s} suggestion={s} onClick={enviar} className="h-7 px-3 text-xs" />
              ))}
            </Suggestions>
          )}
          <form onSubmit={(e) => { e.preventDefault(); enviar(entrada); }}
            className="flex items-end gap-2 rounded-xl border bg-background p-1.5 shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30">
            <Textarea
              value={entrada}
              onChange={(e) => setEntrada(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(entrada); } }}
              placeholder={rol === 'funcionario' ? 'Pregunte por una zona, un inmueble o la lluvia…' : 'Pregunte por una zona o por la lluvia…'}
              aria-label="Mensaje para el asistente"
              rows={1}
              className="max-h-36 min-h-9 resize-none border-0 bg-transparent px-2 py-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
            {ocupado ? (
              <Button type="button" size="icon" variant="secondary" onClick={() => stop()} aria-label="Detener"><Square className="size-3.5 fill-current" /></Button>
            ) : (
              <Button type="submit" size="icon" disabled={!entrada.trim()} aria-label="Enviar"><ArrowUp /></Button>
            )}
          </form>
          <p className="mt-2 text-center text-[11px] text-muted-foreground max-sm:hidden">Responde Qwen3 1.7B en este equipo con QVAC. Sin internet; los datos no salen del computador.</p>
        </div>
      </section>
    </div>
  );
}

function Bienvenida({ rol, alElegir }: { rol: Rol; alElegir: (t: string) => void }) {
  const lista = SUGERENCIAS.map((s) => (s.soloFuncionario && rol !== 'funcionario' ? { ...s, texto: 'Muéstrame las zonas de ladera', Icono: Waves, ayuda: 'Zonas de deslizamiento en el mapa', soloFuncionario: false } : s));
  return (
    <div className="flex flex-col gap-5 pt-2">
      <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
        <div className="mb-3 flex size-9 items-center justify-center rounded-lg bg-acento/10 text-acento"><Sparkles className="size-5" /></div>
        <h1 className="text-xl font-semibold tracking-tight">¿Qué quiere revisar hoy?</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {rol === 'funcionario'
            ? 'Pregunte en lenguaje natural. El asistente consulta el modelo de riesgo, mueve el mapa y le muestra las cifras.'
            : 'Consulta pública: el asistente solo usa cifras por zona o barrio. Ningún hogar se puede identificar.'}
        </p>
      </motion.div>
      <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
        {lista.map((s, i) => (
          <motion.div key={s.texto} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 + i * 0.06, duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}>
            <Card size="sm" className="h-full cursor-pointer gap-1 transition-colors hover:bg-muted/60 has-focus-visible:ring-2 has-focus-visible:ring-ring">
              <button className="flex h-full flex-col items-start gap-1.5 px-3 text-left outline-none" onClick={() => alElegir(s.texto)}>
                <s.Icono className="size-4 text-acento" />
                <span className="text-sm font-medium">{s.texto}</span>
                <span className="text-xs text-muted-foreground">{s.ayuda}</span>
              </button>
            </Card>
          </motion.div>
        ))}
      </div>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}>
        <div className="flex flex-wrap gap-2">
          <Suggestion suggestion={EXTRA} onClick={alElegir} className="h-8 gap-1.5"><CloudRain className="size-3.5" /> {EXTRA}</Suggestion>
          <Suggestion suggestion={EXTRA2} onClick={alElegir} className="h-8 gap-1.5"><Waves className="size-3.5" /> {EXTRA2}</Suggestion>
        </div>
      </motion.div>
    </div>
  );
}

// Mientras llega el primer texto: shimmer + líneas esqueleto + segundos transcurridos (la IA en CPU tarda 10–15 s).
function Esperando() {
  const [s, setS] = useState(0);
  useEffect(() => { const t0 = Date.now(); const i = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 500); return () => clearInterval(i); }, []);
  const fase = s < 3 ? 'Consultando el modelo de riesgo…' : s < 8 ? 'La IA local está redactando…' : 'Casi listo, la IA corre en este equipo…';
  return (
    <div className="w-full space-y-2.5" aria-live="polite" aria-busy="true">
      <div className="flex items-center gap-2 text-sm">
        <Shimmer duration={1.6}>{fase}</Shimmer>
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">{s} s</span>
      </div>
      <Skeleton className="h-3.5 w-[92%]" />
      <Skeleton className="h-3.5 w-[78%]" />
      <Skeleton className="h-3.5 w-[56%]" />
    </div>
  );
}

function LeyendaMapa({ publico, lluvia }: { publico: boolean; lluvia: boolean }) {
  return (
    <div className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap gap-x-3 gap-y-1 rounded-lg border bg-background/90 px-2.5 py-1.5 text-[11px] shadow-xs backdrop-blur max-sm:hidden">
      {(['critico', 'alto', 'medio', 'bajo'] as Nivel[]).map((k) => (
        <span key={k} className="flex items-center gap-1 whitespace-nowrap"><MarcaNivel nivel={k} />{NIVEL[k].nombre}</span>
      ))}
      {publico && <span className="text-muted-foreground">(proporción de críticos por zona)</span>}
      {lluvia && <span className="flex items-center gap-1 whitespace-nowrap text-red-700"><span className="size-2.5 rounded-sm bg-red-600/60" />Zona en alerta</span>}
    </div>
  );
}


const ORIGEN: Record<string, string> = { qvac: 'IA local QVAC', cache: 'Caché', plantilla: 'Plantilla', reglas: 'Reglas', privacidad: 'Privacidad', sin_datos: 'Sin datos', respaldo: 'Respaldo local' };

function ChipOrigen({ meta }: { meta: ChatMetadata }) {
  const s = meta.ms != null ? (meta.ms / 1000).toLocaleString('es-CO', { maximumFractionDigits: 1 }) : null;
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-muted-foreground">
      <span className="inline-flex items-center gap-1"><span className="size-1.5 rounded-full bg-acento" />{ORIGEN[meta.origen ?? ''] ?? meta.origen}</span>
      {meta.modelo && <span>· {meta.modelo}</span>}
      {s && <span className="tabular-nums">· {s} s</span>}
    </p>
  );
}
