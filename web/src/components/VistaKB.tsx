import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, CircleDashed, ExternalLink, EyeOff, FilePlus2, Globe2, History, Lock, RefreshCw, Save, Search, Trash2, Upload, X } from 'lucide-react';
import { api } from '@/lib/api';
import type { DocKb, DocKbTexto, EstadoKb, ListaKb, RegistroKb, Rol, TipoKb } from '@/lib/types';
import { n } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

const TIPO: Record<TipoKb, string> = { norma: 'Norma', guia: 'Guía', plan: 'Plan', protocolo: 'Protocolo', metodologia: 'Metodología', otro: 'Otro' };
const VIGENCIA = { vigente: 'Vigente', derogada: 'Derogada', en_revision: 'En revisión' } as const;
const ACCION = { crear: 'Creó', editar: 'Editó', desactivar: 'Desactivó', activar: 'Activó', eliminar: 'Envió a la papelera' } as const;
const fecha = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const campoCls = 'h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50';

/* Estado del índice: punto + texto, nunca solo color. */
function ChipIndice({ e }: { e: EstadoKb | null }) {
  if (!e) return null;
  const t = {
    al_dia: ['bg-acento', 'Índice al día'], indexando: ['animate-pulso bg-amber-600', `Indexando ${n(e.indexados)} de ${n(e.fragmentos)}`],
    esperando_modelo: ['animate-pulso bg-amber-600', 'Esperando el modelo de embeddings'], solo_palabras: ['bg-muted-foreground/50', 'IA apagada: búsqueda por palabras'],
    sin_cargar: ['bg-muted-foreground/50', 'Sin cargar'], error: ['bg-red-600', 'Error al indexar'],
  }[e.estado];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-1 text-xs font-medium" title={e.error ?? `${e.modelo} · ${n(e.fragmentos)} fragmentos de ${n(e.activos)} documentos activos`}>
      <span className={cn('size-1.5 rounded-full', t[0])} aria-hidden />{t[1]}
    </span>
  );
}

function Visibilidad({ v }: { v: DocKb['visibilidad'] }) {
  return v === 'publica'
    ? <span className="inline-flex items-center gap-1 text-xs text-acento"><Globe2 className="size-3" aria-hidden /> Pública</span>
    : <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><Lock className="size-3" aria-hidden /> Interna</span>;
}

/** Zona para arrastrar y soltar (o elegir) PDF, DOCX, MD o TXT. */
function Subir({ rol, extensiones, maxMb, alSubir }: { rol: Rol; extensiones: string[]; maxMb: number; alSubir: (d: DocKbTexto) => void }) {
  const [encima, setEncima] = useState(false);
  const [estado, setEstado] = useState<{ tono: 'info' | 'error'; texto: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const subir = async (f: File) => {
    const ext = f.name.slice(f.name.lastIndexOf('.')).toLowerCase();
    if (!extensiones.includes(ext)) return setEstado({ tono: 'error', texto: `Formato no admitido (${ext}). Use PDF, DOCX, MD o TXT.` });
    if (f.size > maxMb * 1048576) return setEstado({ tono: 'error', texto: `El archivo pasa de ${maxMb} MB.` });
    setEstado({ tono: 'info', texto: `Convirtiendo «${f.name}» a texto…` });
    const base64 = await new Promise<string>((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => mal(r.error); r.readAsDataURL(f); });
    try {
      const { documento } = await api.kb.crear(rol, { archivo: { nombre: f.name, base64 }, visibilidad: 'interna' });
      setEstado({ tono: 'info', texto: `Listo: «${documento.titulo}» quedó como interna. Revise los datos y guárdelo.` });
      alSubir(documento);
    } catch (e) { setEstado({ tono: 'error', texto: String((e as Error).message) }); }
  };
  return (
    <div>
      <button type="button" onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setEncima(true); }} onDragLeave={() => setEncima(false)}
        onDrop={(e) => { e.preventDefault(); setEncima(false); const f = e.dataTransfer.files[0]; if (f) subir(f); }}
        className={cn('flex w-full flex-col items-center gap-1 rounded-xl border border-dashed px-3 py-4 text-center text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
          encima ? 'border-acento bg-acento/5' : 'hover:bg-muted/50')}>
        <Upload className="size-5 text-muted-foreground" aria-hidden />
        <span className="font-medium">Arrastre un archivo o haga clic</span>
        <span className="text-xs text-muted-foreground">PDF, DOCX, MD o TXT · hasta {maxMb} MB · se convierte a texto aquí mismo</span>
      </button>
      <input ref={input} type="file" accept={extensiones.join(',')} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) subir(f); e.target.value = ''; }} />
      {estado && <p role={estado.tono === 'error' ? 'alert' : 'status'} className={cn('mt-2 text-xs', estado.tono === 'error' ? 'text-red-700' : 'text-muted-foreground')}>{estado.texto}</p>}
    </div>
  );
}

type Borrador = Pick<DocKbTexto, 'titulo' | 'tipo' | 'fuente' | 'url' | 'fecha' | 'vigencia' | 'visibilidad' | 'resumen' | 'texto'>;
const aBorrador = (d: DocKbTexto): Borrador => ({ titulo: d.titulo, tipo: d.tipo, fuente: d.fuente ?? '', url: d.url ?? '', fecha: d.fecha ?? '', vigencia: d.vigencia, visibilidad: d.visibilidad, resumen: d.resumen ?? '', texto: d.texto });
const VACIO: Borrador = { titulo: '', tipo: 'protocolo', fuente: '', url: '', fecha: '', vigencia: 'vigente', visibilidad: 'interna', resumen: '', texto: '' };

/** Editor simple: metadatos arriba, texto en Markdown abajo y registro de cambios. */
function Editor({ rol, doc, opciones, alGuardar, alCerrar }: {
  rol: Rol; doc: DocKbTexto | null; opciones: ListaKb['opciones']; alGuardar: (d: DocKbTexto | null) => void; alCerrar: () => void;
}) {
  const [b, setB] = useState<Borrador>(doc ? aBorrador(doc) : VACIO);
  const [registro, setRegistro] = useState<RegistroKb[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState<{ tono: 'ok' | 'error'; texto: string } | null>(null);
  useEffect(() => { setB(doc ? aBorrador(doc) : VACIO); setMsg(null); if (doc) api.kb.registro(rol, doc.id).then((r) => setRegistro(r.registro)).catch(() => setRegistro([])); else setRegistro([]); }, [doc, rol]);
  const cambiado = useMemo(() => !doc || (Object.keys(b) as (keyof Borrador)[]).some((k) => String(b[k] ?? '') !== String(aBorrador(doc)[k] ?? '')), [b, doc]);
  const campo = (k: keyof Borrador) => ({ value: (b[k] as string) ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setB({ ...b, [k]: e.target.value }) });

  const hacer = async (fn: () => Promise<DocKbTexto | null>, ok: string) => {
    setOcupado(true); setMsg(null);
    try { const d = await fn(); setMsg({ tono: 'ok', texto: ok }); alGuardar(d); } catch (e) { setMsg({ tono: 'error', texto: String((e as Error).message) }); } finally { setOcupado(false); }
  };
  const guardar = () => hacer(async () => (doc ? (await api.kb.editar(rol, doc.id, b)).documento : (await api.kb.crear(rol, b)).documento), 'Guardado. El chat ya usa esta versión.');
  const activar = () => doc && hacer(async () => (await api.kb.editar(rol, doc.id, { activo: !doc.activo })).documento, doc.activo ? 'Desactivado: el chat deja de usarlo.' : 'Activado: el chat vuelve a usarlo.');
  const eliminar = () => doc && window.confirm(`¿Enviar «${doc.titulo}» a la papelera? El chat deja de usarlo; el archivo queda en data/kb/_papelera.`)
    && hacer(async () => { await api.kb.eliminar(rol, doc.id); return null; }, 'Enviado a la papelera.');

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold">{doc ? doc.titulo : 'Documento nuevo'}</h3>
          {doc && <p className="text-xs text-muted-foreground">Actualizado {fecha(doc.actualizado)} por {doc.actualizado_por ?? '—'} · {n(doc.caracteres)} caracteres · {n(doc.fragmentos)} fragmentos</p>}
        </div>
        <Button variant="ghost" size="icon" onClick={alCerrar} aria-label="Cerrar el editor"><X /></Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-2">Título<Input {...campo('titulo')} required /></label>
        <label className="flex flex-col gap-1 text-xs font-medium">Tipo
          <select className={campoCls} {...campo('tipo')}>{opciones.tipos.map((t) => <option key={t} value={t}>{TIPO[t]}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">Visibilidad
          <select className={campoCls} {...campo('visibilidad')}>
            <option value="interna">Interna (solo personal de la entidad)</option>
            <option value="publica">Pública (también Ciudadanía)</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">Fuente o entidad<Input {...campo('fuente')} placeholder="UNGRD, SGC, Alcaldía…" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium">Fecha<Input {...campo('fecha')} placeholder="AAAA o AAAA-MM-DD" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium">Vigencia
          <select className={campoCls} {...campo('vigencia')}>{opciones.vigencias.map((v) => <option key={v} value={v}>{VIGENCIA[v]}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">Enlace<Input {...campo('url')} placeholder="https://…" type="url" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-2">Resumen<Input {...campo('resumen')} placeholder="Una línea: de qué trata" /></label>
      </div>

      <label className="flex min-h-0 flex-1 flex-col gap-1 text-xs font-medium">
        <span>Texto (Markdown: «## Título» parte el documento en secciones que el chat cita)</span>
        {doc?.incluido && <span className="font-normal text-muted-foreground">Hoy se lee de <code className="font-mono">{doc.incluir}</code>. Si lo edita aquí, el texto pasa a vivir en la base.</span>}
        <Textarea {...campo('texto')} className="field-sizing-fixed min-h-64 flex-1 font-mono text-[0.8125rem] leading-relaxed" placeholder="Pegue o escriba el texto. Guarde solo resúmenes y fragmentos de documentos con derechos de autor, con su enlace." />
      </label>

      {msg && <p role={msg.tono === 'error' ? 'alert' : 'status'} className={cn('text-sm', msg.tono === 'error' ? 'text-red-700' : 'text-acento')}>{msg.texto}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={guardar} disabled={ocupado || !cambiado || !b.titulo.trim() || !b.texto.trim()}><Save /> Guardar</Button>
        {doc && <Button variant="outline" onClick={activar} disabled={ocupado}>{doc.activo ? <><EyeOff /> Desactivar</> : <><CheckCircle2 /> Activar</>}</Button>}
        {doc && <Button variant="ghost" className="ml-auto text-red-700 hover:text-red-800" onClick={eliminar} disabled={ocupado}><Trash2 /> Papelera</Button>}
      </div>

      {registro.length > 0 && (
        <details className="rounded-lg border px-3 py-2 text-xs">
          <summary className="flex cursor-pointer items-center gap-1.5 font-medium"><History className="size-3.5" aria-hidden /> Registro de cambios ({registro.length})</summary>
          <ul className="mt-2 space-y-1 text-muted-foreground">
            {registro.map((r, i) => <li key={i}><span className="tabular-nums">{fecha(r.fecha)}</span> · <span className="text-foreground">{r.usuario}</span> ({r.rol}) · {ACCION[r.accion]}{r.campos?.length ? `: ${r.campos.join(', ')}` : ''}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

export function VistaKB({ rol }: { rol: Rol }) {
  const [lista, setLista] = useState<ListaKb | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [tipo, setTipo] = useState('');
  const [vis, setVis] = useState('');
  const [sel, setSel] = useState<DocKbTexto | 'nuevo' | null>(null);
  const [indice, setIndice] = useState<EstadoKb | null>(null);

  const leer = useCallback(() => api.kb.listar(rol).then((l) => { setLista(l); setIndice(l.indice); setError(null); }).catch((e) => setError(String(e?.message ?? e))), [rol]);
  useEffect(() => { leer(); }, [leer]);
  // Mientras indexa, el estado se refresca solo.
  useEffect(() => {
    if (!indice || !['indexando', 'esperando_modelo'].includes(indice.estado)) return;
    const t = setInterval(() => api.kb.estado(rol).then((e) => { setIndice(e); if (e.estado === 'al_dia') leer(); }).catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [indice, rol, leer]);

  const abrir = (id: string) => api.kb.obtener(rol, id).then(setSel).catch((e) => setError(String(e?.message ?? e)));
  const docs = (lista?.documentos ?? []).filter((d) => (!tipo || d.tipo === tipo) && (!vis || d.visibilidad === vis)
    && (!q || `${d.titulo} ${d.fuente ?? ''} ${d.resumen ?? ''}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''))));
  const selId = sel && sel !== 'nuevo' ? sel.id : null;

  return (
    <div className="scroll-fino absolute inset-0 overflow-y-auto">
      <div className="mx-auto flex max-w-6xl flex-col gap-5 p-3 pb-8 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight"><BookOpen className="size-5 text-acento" aria-hidden /> Base de conocimiento</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Normas, guías, planes y protocolos con los que responde el Asistente, citando la fuente. Ciudadanía solo ve los documentos públicos. Cada cambio queda registrado y el índice se actualiza solo.</p>
          </div>
          <div className="flex items-center gap-2">
            <ChipIndice e={indice} />
            <Button variant="outline" size="sm" onClick={() => api.kb.reindexar(rol).then(setIndice).then(leer).catch((e) => setError(String(e?.message ?? e)))}><RefreshCw /> Reindexar</Button>
          </div>
        </div>

        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">No se pudo leer la base de conocimiento: {error}</p>}
        {!lista && !error && <p className="text-sm text-muted-foreground" aria-busy="true">Cargando documentos…</p>}

        {lista && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <section aria-label="Documentos" className="flex flex-col gap-3">
              <Subir rol={rol} extensiones={lista.opciones.extensiones} maxMb={lista.opciones.max_mb} alSubir={(d) => { setSel(d); leer(); }} />
              <div className="flex flex-wrap gap-2">
                <label className="relative min-w-40 flex-1">
                  <span className="sr-only">Buscar</span>
                  <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
                  <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por título o fuente" className="pl-7" />
                </label>
                <select aria-label="Tipo" className={cn(campoCls, 'w-auto')} value={tipo} onChange={(e) => setTipo(e.target.value)}>
                  <option value="">Todos los tipos</option>{lista.opciones.tipos.map((t) => <option key={t} value={t}>{TIPO[t]}</option>)}
                </select>
                <select aria-label="Visibilidad" className={cn(campoCls, 'w-auto')} value={vis} onChange={(e) => setVis(e.target.value)}>
                  <option value="">Pública e interna</option><option value="publica">Pública</option><option value="interna">Interna</option>
                </select>
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{docs.length} de {lista.total} documentos</span>
                <Button variant="ghost" size="sm" className="h-7" onClick={() => setSel('nuevo')}><FilePlus2 /> Escribir uno</Button>
              </div>
              <ul className="divide-y rounded-xl border">
                {docs.map((d) => (
                  <li key={d.id}>
                    <button type="button" onClick={() => abrir(d.id)} aria-current={selId === d.id ? 'true' : undefined}
                      className={cn('flex w-full flex-col gap-0.5 px-3 py-2.5 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/60', selId === d.id && 'bg-black/[0.04]', !d.activo && 'opacity-60')}>
                      <span className="flex items-start gap-2">
                        <span className="min-w-0 flex-1 text-sm font-medium leading-snug">{d.titulo}</span>
                        {d.indexado === true && <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-acento" aria-label="En el índice" />}
                        {d.indexado === false && <CircleDashed className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-label="Pendiente de indexar" />}
                      </span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                        <span>{TIPO[d.tipo]}</span>·<Visibilidad v={d.visibilidad} />
                        {d.vigencia !== 'vigente' && <>· <span className="text-amber-700">{VIGENCIA[d.vigencia]}</span></>}
                        {!d.activo && <>· <span>Desactivado</span></>}
                        {d.fecha && <>· <span className="tabular-nums">{d.fecha}</span></>}
                        {d.url && <a href={d.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-0.5 hover:text-foreground" aria-label={`Abrir la fuente de ${d.titulo}`}><ExternalLink className="size-3" /></a>}
                      </span>
                    </button>
                  </li>
                ))}
                {!docs.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">Ningún documento con esos filtros.</li>}
              </ul>
            </section>

            <section aria-label="Editor" className="rounded-xl border p-4 lg:sticky lg:top-4 lg:self-start">
              {sel ? (
                <Editor rol={rol} doc={sel === 'nuevo' ? null : sel} opciones={lista.opciones} alCerrar={() => setSel(null)}
                  alGuardar={(d) => { setSel(d); leer(); }} />
              ) : (
                <div className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted-foreground">
                  <BookOpen className="size-6" aria-hidden />
                  <p>Elija un documento para editar su texto o sus datos,<br />o suba uno nuevo.</p>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
