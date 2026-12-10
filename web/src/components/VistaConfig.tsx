import { useCallback, useEffect, useState } from 'react';
import { BellRing, BookOpen, Bot, Workflow, PlugZap, CheckCircle2, CircleDashed, Database, ExternalLink, FileWarning, Handshake, KeyRound, Plug, RefreshCw, Server, Smartphone } from 'lucide-react';
import { api } from '@/lib/api';
import type { Rol, Servicios, VariableEntorno, Adaptador, EstadoModeloIA, ModeloIA } from '@/lib/types';
import { n } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './ui/tabs';
import { VistaCalidad } from './VistaCalidad';
import { PanelKB } from './kb/PanelKB';
import { PanelAgente } from './agente/PanelAgente';
import { PanelIntegraciones } from './ciudadania/PanelIntegraciones';

/* Estado visual: punto + texto, nunca solo color. */
function Estado({ tono, children }: { tono: 'ok' | 'espera' | 'apagado' | 'error' | 'info'; children: React.ReactNode }) {
  const c = { ok: 'bg-acento', espera: 'animate-pulso bg-amber-600', apagado: 'bg-muted-foreground/50', error: 'bg-red-600', info: 'bg-sky-600' }[tono];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2 py-0.5 text-xs font-medium">
      <span className={cn('size-1.5 rounded-full', c)} aria-hidden />{children}
    </span>
  );
}

function Fila({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="min-w-0 text-right font-medium tabular-nums">{v ?? '—'}</dd>
    </div>
  );
}

/** Nombres de variables de entorno y si están configuradas. Nunca su valor. */
function Variables({ vars }: { vars: VariableEntorno[] }) {
  if (!vars.length) return null;
  return (
    <div className="mt-3 rounded-lg bg-muted/50 p-2.5">
      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><KeyRound className="size-3.5" aria-hidden /> Variables de entorno (solo el nombre)</p>
      <ul className="flex flex-wrap gap-1.5">
        {vars.map((x) => (
          <li key={x.nombre} className="inline-flex items-center gap-1 rounded-md border bg-background px-1.5 py-0.5 font-mono text-[0.6875rem]">
            {x.nombre}
            <span className={cn('font-sans font-medium', x.configurada ? 'text-acento' : 'text-muted-foreground')}>{x.configurada ? '· sí' : '· no'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ms = (x: number | null | undefined) => (x == null ? null : x >= 1000 ? `${(x / 1000).toFixed(1).replace('.', ',')} s` : `${x} ms`);
const fecha = (iso: string) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
const tonoIA = (e: string) => (e === 'listo' ? 'ok' : e === 'apagado' ? 'apagado' : e === 'error' ? 'error' : 'espera') as 'ok' | 'apagado' | 'error' | 'espera';
const ESTADO_ADAPTADOR: Record<Adaptador['estado'], { texto: string; tono: 'ok' | 'info' | 'apagado'; Icono: typeof Plug }> = {
  conectado: { texto: 'Conectado', tono: 'ok', Icono: CheckCircle2 },
  disponible: { texto: 'Disponible, no conectado', tono: 'info', Icono: CircleDashed },
  convenio: { texto: 'Requiere convenio', tono: 'apagado', Icono: Handshake },
};

function Tarjeta({ Icono, titulo, descripcion, estado, children, className }: {
  Icono: typeof Plug; titulo: string; descripcion?: string; estado?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <Card className={cn('gap-3 rounded-xl shadow-xs', className)}>
      <CardHeader className="flex flex-row items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-acento/10 text-acento"><Icono className="size-[1.125rem]" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <CardTitle className="text-base">{titulo}</CardTitle>
          {descripcion && <CardDescription className="mt-0.5">{descripcion}</CardDescription>}
        </div>
        {estado}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const ESTADO_MODELO: Record<EstadoModeloIA, { texto: string; tono: 'ok' | 'espera' | 'apagado' | 'error' | 'info' }> = {
  listo: { texto: 'Listo', tono: 'ok' },
  cargando: { texto: 'Cargando', tono: 'espera' },
  no_cargado: { texto: 'No cargado', tono: 'info' },
  no_descargado: { texto: 'Sin descargar', tono: 'apagado' },
  error: { texto: 'Error', tono: 'error' },
  apagado: { texto: 'Apagado', tono: 'apagado' },
};

/** Modelos QVAC: los nuevos cargan solo la primera vez que se usan y nunca se descargan sin aprobación. */
function ModelosIA({ modelos }: { modelos: ModeloIA[] }) {
  return (
    <div className="mt-3 rounded-lg border p-2.5">
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">Modelos (se cargan al usarse por primera vez)</p>
      <ul className="divide-y">
        {modelos.map((m) => {
          const e = ESTADO_MODELO[m.estado] ?? ESTADO_MODELO.no_cargado;
          return (
            <li key={m.id} className="flex items-start justify-between gap-2 py-1.5 text-xs">
              <div className="min-w-0">
                <p className="font-medium">{m.nombre}{m.experimental && <span className="ml-1.5 rounded border px-1 py-px text-[0.625rem] font-normal text-amber-800">experimental</span>}</p>
                <p className="text-muted-foreground">{m.uso} · {n(m.tamano_mb)} MB · {m.licencia}</p>
                {m.error && <p className="text-red-700">{m.error}</p>}
              </div>
              <Estado tono={e.tono}>{e.texto}</Estado>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type Inferencia = NonNullable<Servicios['ia']['inferencia']>;

/** «Inferencia: este equipo | Fabric del evento». Solo Prevención ve Configuración; el cambio vive en memoria del servidor. */
function InterruptorInferencia({ rol, inf, alCambiar }: { rol: Rol; inf: Inferencia; alCambiar: () => void }) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opciones = [
    { id: 'local' as const, etiqueta: 'Este equipo', disponible: inf.local_disponible !== false, motivo: 'El modelo local no está cargado (el servidor arrancó con QVAC_PROVEEDOR=fabric).' },
    { id: 'fabric' as const, etiqueta: 'Fabric del evento', disponible: !!inf.fabric_disponible, motivo: inf.motivo_fabric ?? 'QVAC Fabric no está configurado.' },
  ];
  const elegir = async (p: 'local' | 'fabric') => {
    if (p === inf.proveedor) return;
    setEnviando(true); setError(null);
    try { await api.elegirInferencia(rol, p); alCambiar(); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo cambiar la inferencia.'); }
    finally { setEnviando(false); }
  };
  return (
    <div className="py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground" id="etq-inferencia">Inferencia</span>
        <div role="radiogroup" aria-labelledby="etq-inferencia" className="inline-flex rounded-full border bg-muted/40 p-0.5">
          {opciones.map((o) => (
            <button key={o.id} type="button" role="radio" aria-checked={inf.proveedor === o.id}
              disabled={enviando || (!o.disponible && inf.proveedor !== o.id)} title={!o.disponible ? o.motivo : undefined}
              onClick={() => elegir(o.id)}
              className={cn('rounded-full px-3 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                inf.proveedor === o.id ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground')}>
              {o.etiqueta}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-right text-xs text-muted-foreground">
        {inf.proveedor === 'fabric'
          ? 'El chat usa el servidor QVAC Fabric del evento. Fichas y explicaciones de viviendas siguen en este equipo.'
          : 'Todo corre en este equipo, sin internet.'}
        {!inf.fabric_disponible && inf.motivo_fabric ? ` Fabric: ${inf.motivo_fabric}.` : ''}
        {inf.url_configurada || inf.token_configurado ? ` URL configurada: ${inf.url_configurada ? 'sí' : 'no'} · token configurado: ${inf.token_configurado ? 'sí' : 'no'}.` : ''}
      </p>
      {error && <p role="alert" className="mt-1 text-right text-xs text-red-700">{error}</p>}
    </div>
  );
}

function PanelServicios({ rol }: { rol: Rol }) {
  const [s, setS] = useState<Servicios | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const leer = useCallback(() => {
    setCargando(true);
    api.servicios(rol).then((x) => { setS(x); setError(null); }).catch((e) => setError(String(e?.message ?? e))).finally(() => setCargando(false));
  }, [rol]);
  useEffect(() => { leer(); const t = setInterval(leer, 15000); return () => clearInterval(t); }, [leer]);

  return (
    <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Servicios e integraciones</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Qué usa la app hoy, qué está listo para conectar y qué requiere convenio. Las claves viven en el archivo <code className="font-mono text-xs">.env</code> del servidor: aquí solo se ve si están configuradas, nunca su valor.</p>
          </div>
          <Button variant="outline" size="sm" onClick={leer} disabled={cargando}><RefreshCw className={cn(cargando && 'animate-spin')} /> Comprobar ahora</Button>
        </div>

        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">No se pudo leer el estado de los servicios: {error}</p>}
        {!s && !error && <p className="text-sm text-muted-foreground" aria-busy="true">Comprobando servicios…</p>}

        {s && (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              <Tarjeta Icono={Bot} titulo="IA local · QVAC" descripcion={s.ia.motor}
                estado={<Estado tono={tonoIA(s.ia.estado_llm)}>{s.ia.estado_llm === 'listo' ? 'Listo' : s.ia.estado_llm === 'apagado' ? 'Apagado' : s.ia.estado_llm === 'error' ? 'Error' : 'Cargando'}</Estado>}>
                <dl className="divide-y">
                  <Fila k="Modelo de lenguaje" v={s.ia.llm} />
                  <Fila k="Embeddings" v={<span>{s.ia.embeddings} · {s.ia.estado_embeddings}</span>} />
                  <Fila k="Dónde corre" v={s.ia.dispositivo} />
                  <Fila k="Índice de búsqueda" v={`${n(s.ia.indice.indexados)} de ${n(s.ia.indice.documentos)} documentos`} />
                  <Fila k="Latencia media (todas)" v={s.ia.latencia.respuestas ? `${ms(s.ia.latencia.ms_media)} en ${n(s.ia.latencia.respuestas)} respuestas` : 'Sin respuestas desde el arranque'} />
                  <Fila k="Latencia media del modelo" v={ms(s.ia.latencia.ms_media_ia) ?? 'Sin respuestas del modelo aún'} />
                  <Fila k="Carga del modelo" v={ms(s.ia.ms_carga.llm) ?? '—'} />
                  {s.ia.inferencia && <InterruptorInferencia rol={rol} inf={s.ia.inferencia} alCambiar={leer} />}
                  {s.ia.nodo && <Fila k="Nodo QVAC" v={`${s.ia.nodo.equipo === 'este equipo' ? 'Este equipo' : s.ia.nodo.equipo} · P2P ${s.ia.nodo.p2p}${s.ia.nodo.pares != null ? ` · ${n(s.ia.nodo.pares)} pares conectados` : ''}`} />}
                  {s.ia.recursos && (
                    <Fila k="RAM del equipo" v={`${s.ia.recursos.ram_total_gb != null ? `${String(s.ia.recursos.ram_total_gb).replace('.', ',')} GB` : '—'}${s.ia.recursos.ram_libre_gb != null ? ` · ${String(s.ia.recursos.ram_libre_gb).replace('.', ',')} GB libres` : ''}`} />
                  )}
                  {s.ia.llm_elegido && <Fila k="Modelo elegido" v={<span className="block max-w-72 text-right" title={s.ia.llm_elegido.motivo}>{s.ia.llm_elegido.nombre}<span className="block text-xs font-normal text-muted-foreground">{s.ia.llm_elegido.motivo}</span></span>} />}
                  {s.ia.rerank && <Fila k="Reranking" v={s.ia.rerank.activo ? `Activo · k=${s.ia.rerank.k}${s.ia.rerank.umbral != null ? ` · umbral ${s.ia.rerank.umbral}` : ''}` : s.ia.rerank.modo === 'off' ? 'Apagado' : 'Inactivo (modelo sin descargar)'} />}
                  {(s.ia.cancelaciones || s.ia.reintentos) ? <Fila k="Detenidas · reintentos" v={`${n(s.ia.cancelaciones ?? 0)} · ${n(s.ia.reintentos ?? 0)}`} /> : null}
                </dl>
                {s.ia.error && <p className="mt-2 text-xs text-red-700">{s.ia.error}</p>}
                {s.ia.modelos && <ModelosIA modelos={s.ia.modelos} />}
                <Variables vars={s.ia.variables} />
              </Tarjeta>

              <Tarjeta Icono={Database} titulo="Datos del territorio" descripcion={`${s.territorio.municipio}, ${s.territorio.departamento}`}
                estado={<Estado tono="ok">Cargado</Estado>}>
                <dl className="divide-y">
                  <Fila k="Territorio activo" v={<span className="font-mono text-xs">{s.territorio.id}</span>} />
                  <Fila k="DIVIPOLA" v={s.territorio.divipola} />
                  <Fila k="Fuente" v={<span className="block max-w-72 truncate" title={s.territorio.fuente}>{s.territorio.fuente}</span>} />
                  <Fila k="Última carga" v={fecha(s.territorio.ultima_carga)} />
                  <Fila k="Registros" v={`${n(s.territorio.registros.inmuebles)} inmuebles · ${n(s.territorio.registros.hogares)} hogares · ${n(s.territorio.registros.zonas)} zonas`} />
                  <Fila k="Calidad" v={`${n(s.territorio.calidad.hallazgos)} hallazgos · ${String(s.territorio.calidad.confiabilidad_global_pct).replace('.', ',')} % confiable`} />
                  <Fila k="Modelo de riesgo" v={`v${s.territorio.modelo}`} />
                </dl>
                <Variables vars={s.territorio.variables} />
              </Tarjeta>

              <Tarjeta Icono={BellRing} titulo="Notificaciones" descripcion={`Proveedor: ${s.notificaciones.nombre}`}
                estado={<Estado tono={!s.notificaciones.configurado ? 'espera' : s.notificaciones.modo === 'real' ? 'ok' : 'info'}>{`${s.notificaciones.modo === 'real' ? 'Real' : 'Prueba'} · ${s.notificaciones.canales.find((c) => c.id === 'sms')?.nombre.match(/\(([^)]+)\)/)?.[1] ?? s.notificaciones.nombre}${s.notificaciones.configurado ? '' : ' · falta configurar'}`}</Estado>}>
                <div className="flex flex-wrap gap-1.5">
                  {s.notificaciones.canales.map((c) => <span key={c.id} className="rounded-md border bg-background px-2 py-0.5 text-xs">{c.nombre}</span>)}
                </div>
                <p className="mt-2.5 text-xs text-muted-foreground">{s.notificaciones.nota}</p>
                <Variables vars={s.notificaciones.variables} />
              </Tarjeta>

              <div className="grid gap-4">
                <Tarjeta Icono={FileWarning} titulo="Alerta CAP" descripcion={s.cap.version}
                  estado={<Estado tono="ok">{s.cap.exporta ? 'Se exporta' : 'Apagada'}</Estado>}>
                  <dl className="divide-y">
                    <Fila k="Estado del mensaje" v={<span className="font-mono text-xs">status={s.cap.status}</span>} />
                    <Fila k="Endpoint" v={<span className="font-mono text-xs">{s.cap.endpoint}</span>} />
                  </dl>
                </Tarjeta>
                <Tarjeta Icono={Server} titulo="Servidor" descripcion={`Node ${s.servidor.node}`}
                  estado={<Estado tono="ok">En línea</Estado>}>
                  <dl className="divide-y">
                    <Fila k="Activo desde" v={fecha(s.servidor.activo_desde)} />
                    <Fila k="App instalable (PWA)" v={<span className="inline-flex items-center gap-1"><Smartphone className="size-3.5" aria-hidden />{s.pwa.manifest && s.pwa.service_worker ? 'Sí' : 'Parcial'}</span>} />
                  </dl>
                  <Variables vars={s.servidor.variables} />
                </Tarjeta>
              </div>
            </div>

            <section aria-labelledby="t-adaptadores" className="flex flex-col gap-3">
              <div>
                <h3 id="t-adaptadores" className="text-base font-semibold tracking-tight">Adaptadores de datos</h3>
                <p className="text-sm text-muted-foreground">Fuentes previstas en la plantilla de territorios. El modelo de riesgo corre con el sample del reto. El clima en tiempo real y la búsqueda de direcciones se encienden en la pestaña Integraciones; los datos abiertos de abajo son fuentes reales en uso.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {[...s.adaptadores, ...s.territorio.capas_abiertas.map((c) => ({ id: c.id, nombre: c.nombre, entidad: c.entidad, alimenta: `${c.uso ?? c.tipo} · verificada ${c.verificado}`, estado: 'disponible' as const, licencia: c.licencia, url: c.url }))].map((a) => {
                  const e = ESTADO_ADAPTADOR[a.estado];
                  return (
                    <Card key={a.id} className="gap-2 rounded-xl py-4 shadow-xs">
                      <CardHeader className="px-4">
                        <div className="flex items-start justify-between gap-2">
                          <CardTitle className="text-sm leading-snug">{a.nombre}</CardTitle>
                          <Estado tono={e.tono}>{e.texto}</Estado>
                        </div>
                        <CardDescription className="text-xs">{a.entidad}</CardDescription>
                      </CardHeader>
                      <CardContent className="flex flex-col gap-1.5 px-4 text-xs">
                        <p><span className="text-muted-foreground">Alimenta: </span>{a.alimenta}</p>
                        <p><span className="text-muted-foreground">Licencia: </span>{a.licencia}</p>
                        {'nota' in a && a.nota && <p className="text-muted-foreground">{a.nota}</p>}
                        {a.url ? (
                          <a href={a.url} target="_blank" rel="noreferrer noopener" className="inline-flex w-fit items-center gap-1 font-medium text-acento underline-offset-4 hover:underline">
                            Ver fuente <ExternalLink className="size-3" aria-hidden /><span className="sr-only">(se abre en otra pestaña)</span>
                          </a>
                        ) : <p className="text-muted-foreground">Enlace por verificar</p>}
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </section>
            {s.datos_abiertos && (
              <section aria-labelledby="t-datos-abiertos" className="flex flex-col gap-3">
                <div>
                  <h3 id="t-datos-abiertos" className="text-base font-semibold tracking-tight">Datos abiertos (datos.gov.co)</h3>
                  <p className="text-sm text-muted-foreground">Contexto del municipio por DIVIPOLA, solo cifras agregadas. Se ven en Indicadores y el asistente las cita con fuente y fecha. <code className="font-mono text-xs">SOCRATA_APP_TOKEN</code> es opcional.</p>
                </div>
                <ul className="divide-y rounded-xl border">
                  {s.datos_abiertos.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                      <span className="min-w-0">
                        <span className="font-medium">{f.nombre}</span>
                        <span className="block text-xs text-muted-foreground">
                          {f.entidad}{f.dataset ? ` · ${f.dataset}` : ''}{f.actualizado_en ? ` · actualizado ${fecha(f.actualizado_en)}` : ''}{f.nota && f.estado === 'requiere_convenio' ? ` · ${f.nota}` : ''}
                        </span>
                      </span>
                      <Estado tono={f.estado === 'en_uso' ? 'ok' : f.estado === 'sin_respuesta' ? 'error' : f.estado === 'consultando' ? 'espera' : 'apagado'}>
                        {{ en_uso: 'En uso', sin_datos: 'Sin datos del municipio', sin_respuesta: 'Sin respuesta', requiere_convenio: 'Requiere convenio', consultando: 'Consultando…' }[f.estado]}
                      </Estado>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <p className="text-xs text-muted-foreground">Actualizado {fecha(s.generado)}. Se comprueba solo cada 15 s.</p>
          </>
        )}
    </div>
  );
}

/** Configuración (solo Prevención): pestañas «Servicios», «Base de conocimiento» y «Agente». */
export function VistaConfig({ rol }: { rol: Rol }) {
  const [pestana, setPestana] = useState(() => localStorage.getItem('config:pestana') ?? 'servicios');
  useEffect(() => { localStorage.setItem('config:pestana', pestana); }, [pestana]);
  return (
    <div className="scroll-fino absolute inset-0 overflow-y-auto">
      <Tabs value={pestana} onValueChange={setPestana} className="mx-auto flex max-w-7xl flex-col gap-5 p-3 pb-8 sm:p-6">
        <TabsList aria-label="Secciones de configuración">
          <TabsTrigger value="servicios"><Plug /> Servicios</TabsTrigger>
          <TabsTrigger value="integraciones"><PlugZap /> Integraciones</TabsTrigger>
          <TabsTrigger value="kb"><BookOpen /> Base de conocimiento</TabsTrigger>
          <TabsTrigger value="agente"><Workflow /> Agente</TabsTrigger>
          <TabsTrigger value="calidad"><Database /> Calidad de datos</TabsTrigger>
        </TabsList>
        <TabsContent value="servicios"><PanelServicios rol={rol} /></TabsContent>
        <TabsContent value="integraciones"><PanelIntegraciones /></TabsContent>
        <TabsContent value="kb"><PanelKB rol={rol} /></TabsContent>
        <TabsContent value="agente"><PanelAgente rol={rol} /></TabsContent>
        {/* Tema técnico: qué errores tenía la data y qué se corrigió (también se abre desde el chat con /calidad). */}
        <TabsContent value="calidad" className="relative h-[calc(100dvh-12rem)] min-h-96 overflow-hidden rounded-xl border"><VistaCalidad rol={rol} /></TabsContent>
      </Tabs>
    </div>
  );
}
