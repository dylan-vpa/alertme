// Base de conocimiento del chat (pestaña de Configuración, solo Prevención).
// Lista con filtros · subir cualquier documento con vista previa de la conversión · editor tipo Notion
// con autoguardado · metadatos en un panel lateral · registro de cambios · estado del índice.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle, BookOpen, Check, CheckCircle2, CircleDashed, ExternalLink, EyeOff, FilePlus2, Globe2, History, Loader2, Lock,
  RefreshCw, Search, Trash2, Upload,
} from 'lucide-react';
import { api } from '@/lib/api';
import type { DocKb, DocKbTexto, EstadoKb, ListaKb, RegistroKb, Rol, TipoKb, VigenciaKb, VisibilidadKb } from '@/lib/types';
import { n } from '@/lib/dominio';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Skeleton } from '../ui/skeleton';

const EditorMarkdown = lazy(() => import('./EditorMarkdown'));

const TIPO: Record<TipoKb, string> = { norma: 'Norma', guia: 'Guía', plan: 'Plan', protocolo: 'Protocolo', metodologia: 'Metodología', otro: 'Otro' };
const VIGENCIA: Record<VigenciaKb, string> = { vigente: 'Vigente', derogada: 'Derogada', en_revision: 'En revisión' };
const ACCION = { crear: 'Creó', editar: 'Editó', desactivar: 'Desactivó', activar: 'Activó', eliminar: 'Envió a la papelera' } as const;
const FORMATO: Record<string, string> = { pdf: 'PDF', docx: 'Word', xlsx: 'Excel', csv: 'CSV', pptx: 'PowerPoint', html: 'HTML', htm: 'HTML', md: 'Markdown', markdown: 'Markdown', txt: 'Texto', png: 'Imagen', jpg: 'Imagen', jpeg: 'Imagen', bmp: 'Imagen' };
const fecha = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const hora = (d: Date) => d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
const sinTildes = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const campoCls = 'h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30';
const mensaje = (e: unknown) => String((e as Error)?.message ?? e);

function CargandoEditor() {
  return <div className="space-y-3 p-2" aria-busy="true"><Skeleton className="h-7 w-2/3" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-4 w-4/6" /></div>;
}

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

function Visibilidad({ v }: { v: VisibilidadKb }) {
  return v === 'publica'
    ? <span className="inline-flex items-center gap-1 text-acento"><Globe2 className="size-3" aria-hidden /> Pública</span>
    : <span className="inline-flex items-center gap-1"><Lock className="size-3" aria-hidden /> Interna</span>;
}

/* ------------------------------------------------------------------ subir con vista previa */
type Previa = { archivo: { nombre: string; base64: string }; markdown: string; titulo: string; formato: string; hojas?: number; caracteres: number; fragmentos: number; ocr?: { motor: string; ms: number | null; paginas: number; total?: number } };

function Subir({ rol, opciones, alGuardar }: { rol: Rol; opciones: ListaKb['opciones']; alGuardar: (d: DocKbTexto) => void }) {
  const [encima, setEncima] = useState(false);
  const [estado, setEstado] = useState<{ tono: 'info' | 'error'; texto: string } | null>(null);
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [meta, setMeta] = useState<{ titulo: string; tipo: TipoKb; visibilidad: VisibilidadKb }>({ titulo: '', tipo: 'otro', visibilidad: 'interna' });
  const [guardando, setGuardando] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const convertir = async (f: File) => {
    const ext = f.name.slice(f.name.lastIndexOf('.')).toLowerCase();
    if (ext === '.xls') return setEstado({ tono: 'error', texto: 'Los .xls antiguos no se leen sin internet: guárdelo como .xlsx o .csv.' });
    if (['.webp', '.tif', '.tiff', '.gif', '.heic', '.heif', '.avif'].includes(ext)) return setEstado({ tono: 'error', texto: 'El OCR local lee PNG, JPG o BMP: convierta la imagen a PNG o JPG.' });
    if (!opciones.extensiones.includes(ext)) return setEstado({ tono: 'error', texto: `Formato no admitido (${ext}).` });
    if (f.size > opciones.max_mb * 1048576) return setEstado({ tono: 'error', texto: `El archivo pasa de ${opciones.max_mb} MB.` });
    setEstado({ tono: 'info', texto: `Convirtiendo «${f.name}»…` });
    try {
      const base64 = await new Promise<string>((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => mal(r.error); r.readAsDataURL(f); });
      const archivo = { nombre: f.name, base64 };
      const c = await api.kb.convertir(rol, archivo);
      setMeta({ titulo: c.titulo, tipo: c.formato === 'xlsx' || c.formato === 'csv' ? 'otro' : 'guia', visibilidad: 'interna' });
      setPrevia({ archivo, ...c });
      setEstado(null);
    } catch (e) { setEstado({ tono: 'error', texto: mensaje(e) }); }
  };

  const guardar = async () => {
    if (!previa) return;
    setGuardando(true);
    try {
      const { documento } = await api.kb.crear(rol, { ...meta, archivo: previa.archivo });
      setPrevia(null); alGuardar(documento);
    } catch (e) { setEstado({ tono: 'error', texto: mensaje(e) }); setPrevia(null); } finally { setGuardando(false); }
  };

  return (
    <div>
      <button type="button" onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setEncima(true); }} onDragLeave={() => setEncima(false)}
        onDrop={(e) => { e.preventDefault(); setEncima(false); const f = e.dataTransfer.files[0]; if (f) convertir(f); }}
        className={cn('flex w-full flex-col items-center gap-1 rounded-xl border border-dashed px-3 py-4 text-center text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
          encima ? 'border-acento bg-acento/5' : 'hover:bg-muted/50')}>
        <Upload className="size-5 text-muted-foreground" aria-hidden />
        <span className="font-medium">Arrastre un archivo o haga clic</span>
        <span className="text-xs text-muted-foreground">PDF (también escaneado), Word, Excel, CSV, PowerPoint, HTML, imagen, MD o TXT · hasta {opciones.max_mb} MB · se convierte aquí, sin internet</span>
      </button>
      <input ref={input} type="file" accept={opciones.extensiones.join(',')} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) convertir(f); e.target.value = ''; }} />
      {estado && <p role={estado.tono === 'error' ? 'alert' : 'status'} className={cn('mt-2 flex items-center gap-1.5 text-xs', estado.tono === 'error' ? 'text-red-700' : 'text-muted-foreground')}>
        {estado.tono === 'info' && <Loader2 className="size-3 animate-spin" aria-hidden />}{estado.texto}</p>}

      <Dialog open={!!previa} onOpenChange={(o) => { if (!o && !guardando) setPrevia(null); }}>
        <DialogContent className="flex max-h-[90dvh] flex-col gap-4 sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Vista previa de la conversión</DialogTitle>
            <DialogDescription>
              {previa && <>{previa.archivo.nombre} · {FORMATO[previa.formato] ?? previa.formato}{previa.hojas !== undefined ? ` · ${previa.hojas} ${previa.hojas === 1 ? 'hoja' : 'hojas'}` : ''}{previa.ocr ? ` · leído con OCR local (${previa.ocr.motor}, ${previa.ocr.total && previa.ocr.total > previa.ocr.paginas ? `${previa.ocr.paginas} de ${previa.ocr.total} páginas` : `${previa.ocr.paginas} ${previa.ocr.paginas === 1 ? 'página' : 'páginas'}`}): revise el texto, puede perder tildes` : ''} · {n(previa.caracteres)} caracteres · {n(previa.fragmentos)} fragmentos para el chat. Así quedará el texto; después lo puede editar.</>}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 sm:grid-cols-[1fr_10rem_12rem]">
            <label className="flex flex-col gap-1 text-xs font-medium">Título<Input value={meta.titulo} onChange={(e) => setMeta({ ...meta, titulo: e.target.value })} /></label>
            <label className="flex flex-col gap-1 text-xs font-medium">Tipo
              <select className={campoCls} value={meta.tipo} onChange={(e) => setMeta({ ...meta, tipo: e.target.value as TipoKb })}>{opciones.tipos.map((t) => <option key={t} value={t}>{TIPO[t]}</option>)}</select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">Visibilidad
              <select className={campoCls} value={meta.visibilidad} onChange={(e) => setMeta({ ...meta, visibilidad: e.target.value as VisibilidadKb })}>
                <option value="interna">Interna</option><option value="publica">Pública (Ciudadanía)</option>
              </select>
            </label>
          </div>
          <div className="scroll-fino min-h-48 flex-1 overflow-y-auto rounded-xl border bg-background py-3">
            {previa && <Suspense fallback={<CargandoEditor />}><EditorMarkdown key={previa.archivo.nombre + previa.caracteres} markdown={previa.markdown} editable={false} etiqueta="Vista previa" /></Suspense>}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPrevia(null)} disabled={guardando}>Cancelar</Button>
            <Button onClick={guardar} disabled={guardando || !meta.titulo.trim()}>{guardando ? <Loader2 className="animate-spin" /> : <Check />} Guardar en la base</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------ documento: editor + metadatos */
type Meta = { titulo: string; tipo: TipoKb; fuente: string; url: string; fecha: string; vigencia: VigenciaKb; visibilidad: VisibilidadKb; resumen: string };
const metaDe = (d: DocKbTexto | null): Meta => ({
  titulo: d?.titulo ?? '', tipo: d?.tipo ?? 'protocolo', fuente: d?.fuente ?? '', url: d?.url ?? '', fecha: d?.fecha ?? '',
  vigencia: d?.vigencia ?? 'vigente', visibilidad: d?.visibilidad ?? 'interna', resumen: d?.resumen ?? '',
});
type Guardado = { estado: 'guardado' | 'pendiente' | 'guardando' | 'error'; cuando?: Date; error?: string };

function IndicadorGuardado({ g }: { g: Guardado }) {
  const c = {
    guardado: [<Check key="i" className="size-3.5 text-acento" />, g.cuando ? `Guardado · ${hora(g.cuando)}` : 'Guardado'],
    pendiente: [<CircleDashed key="i" className="size-3.5" />, 'Cambios sin guardar'],
    guardando: [<Loader2 key="i" className="size-3.5 animate-spin" />, 'Guardando…'],
    error: [<AlertCircle key="i" className="size-3.5 text-red-700" />, `No se guardó: ${g.error}`],
  }[g.estado];
  return <span role="status" aria-live="polite" className={cn('inline-flex items-center gap-1.5 text-xs', g.estado === 'error' ? 'text-red-700' : 'text-muted-foreground')}>{c[0]}{c[1]}</span>;
}

function Documento({ rol, doc, opciones, alCambiar, alEliminar }: {
  rol: Rol; doc: DocKbTexto | null; opciones: ListaKb['opciones']; alCambiar: (d: DocKbTexto) => void; alEliminar: () => void;
}) {
  const [meta, setMeta] = useState<Meta>(() => metaDe(doc));
  const [g, setG] = useState<Guardado>({ estado: 'guardado' });
  const [registro, setRegistro] = useState<RegistroKb[]>([]);
  const idRef = useRef<string | null>(doc?.id ?? null);
  const docRef = useRef(doc);
  const pendiente = useRef<{ texto?: string; meta?: Partial<Meta> }>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const enVuelo = useRef<Promise<void> | null>(null);

  const leerRegistro = useCallback(() => { if (idRef.current) api.kb.registro(rol, idRef.current).then((r) => setRegistro(r.registro)).catch(() => {}); }, [rol]);
  useEffect(() => { leerRegistro(); }, [leerRegistro]);

  // Autoguardado: junta los cambios y guarda 1 s después de la última tecla; uno a la vez.
  const guardar = useCallback(async (): Promise<void> => {
    if (enVuelo.current) { await enVuelo.current; return guardar(); }
    const cambios = pendiente.current;
    if (cambios.texto === undefined && !cambios.meta) return;
    pendiente.current = {};
    const paso = (async () => {
      setG({ estado: 'guardando' });
      try {
        let r;
        if (idRef.current) r = await api.kb.editar(rol, idRef.current, { ...cambios.meta, ...(cambios.texto !== undefined ? { texto: cambios.texto } : {}) });
        else {
          const m = { ...metaDe(null), ...metaDe(docRef.current), ...cambios.meta };
          if (!m.titulo.trim() || !cambios.texto?.trim()) { pendiente.current = { ...cambios, ...pendiente.current }; setG({ estado: 'pendiente' }); return; }
          r = await api.kb.crear(rol, { ...m, texto: cambios.texto });
          idRef.current = r.documento.id;
        }
        docRef.current = r.documento;
        setG({ estado: 'guardado', cuando: new Date() });
        alCambiar(r.documento);
        leerRegistro();
      } catch (e) {
        pendiente.current = { texto: cambios.texto ?? pendiente.current.texto, meta: { ...cambios.meta, ...pendiente.current.meta } };
        setG({ estado: 'error', error: mensaje(e) });
      }
    })();
    enVuelo.current = paso;
    await paso;
    enVuelo.current = null;
  }, [rol, alCambiar, leerRegistro]);

  const programar = useCallback(() => {
    setG((x) => (x.estado === 'guardando' ? x : { estado: 'pendiente' }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { guardar(); }, 1000);
  }, [guardar]);
  // Al salir del documento se guarda lo que falte.
  useEffect(() => () => { clearTimeout(timer.current); guardar(); }, [guardar]);

  const cambiarMeta = <K extends keyof Meta>(k: K, v: Meta[K]) => {
    setMeta((m) => ({ ...m, [k]: v }));
    if (k === 'titulo' && !String(v).trim()) return; // el título no puede quedar vacío
    if (k === 'url' && v && !/^https?:\/\//.test(String(v))) return;
    if (k === 'fecha' && v && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(String(v))) return;
    pendiente.current.meta = { ...pendiente.current.meta, [k]: v };
    programar();
  };
  const activar = async () => {
    const d = docRef.current; if (!d) return;
    try { const r = await api.kb.editar(rol, d.id, { activo: !d.activo }); docRef.current = r.documento; alCambiar(r.documento); leerRegistro(); } catch (e) { setG({ estado: 'error', error: mensaje(e) }); }
  };
  const eliminar = async () => {
    const d = docRef.current; if (!d) return;
    if (!window.confirm(`¿Enviar «${d.titulo}» a la papelera? El chat deja de usarlo; el archivo queda en data/kb/_papelera.`)) return;
    clearTimeout(timer.current); pendiente.current = {};
    try { await api.kb.eliminar(rol, d.id); alEliminar(); } catch (e) { setG({ estado: 'error', error: mensaje(e) }); }
  };
  const d = docRef.current;
  const campo = (k: keyof Meta) => ({ value: meta[k], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => cambiarMeta(k, e.target.value as never) });

  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_15rem]">
      <article className="min-w-0 rounded-xl border bg-background">
        <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
          <IndicadorGuardado g={g} />
          {d && !d.activo && <span className="rounded-full bg-muted px-2 py-0.5 text-xs">Desactivado: el chat no lo usa</span>}
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">{d ? `${n(d.caracteres)} caracteres · ${n(d.fragmentos)} fragmentos` : 'Nuevo: se crea al escribir título y texto'}</span>
        </header>
        <div className="px-1 pt-4 pb-8 sm:px-4">
          <input value={meta.titulo} onChange={(e) => cambiarMeta('titulo', e.target.value)} placeholder="Sin título" aria-label="Título"
            className="mb-2 w-full bg-transparent px-[54px] text-2xl font-semibold tracking-tight outline-none placeholder:text-muted-foreground/60" />
          {d?.incluido && <p className="mx-[54px] mb-2 rounded-lg bg-muted/60 px-2.5 py-1.5 text-xs text-muted-foreground">Este texto se lee de <code className="font-mono">{d.incluir}</code>. Si lo edita aquí, pasa a vivir en la base.</p>}
          <Suspense fallback={<CargandoEditor />}>
            <EditorMarkdown markdown={doc?.texto ?? ''} etiqueta="Texto del documento"
              alCambiar={(md) => { pendiente.current.texto = md; programar(); }} />
          </Suspense>
        </div>
      </article>

      <aside aria-label="Datos del documento" className="flex flex-col gap-3 self-start rounded-xl border p-3 xl:sticky xl:top-4">
        <p className="text-xs font-medium text-muted-foreground">Datos del documento</p>
        <label className="flex flex-col gap-1 text-xs font-medium">Tipo
          <select className={campoCls} {...campo('tipo')}>{opciones.tipos.map((t) => <option key={t} value={t}>{TIPO[t]}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">Visibilidad
          <select className={campoCls} {...campo('visibilidad')}>
            <option value="interna">Interna (solo la entidad)</option><option value="publica">Pública (también Ciudadanía)</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">Vigencia
          <select className={campoCls} {...campo('vigencia')}>{opciones.vigencias.map((v) => <option key={v} value={v}>{VIGENCIA[v]}</option>)}</select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">Fuente o entidad<Input {...campo('fuente')} placeholder="UNGRD, SGC, Alcaldía…" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium">Fecha<Input {...campo('fecha')} placeholder="AAAA o AAAA-MM-DD" /></label>
        <label className="flex flex-col gap-1 text-xs font-medium">Enlace
          <span className="flex items-center gap-1"><Input {...campo('url')} placeholder="https://…" type="url" />
            {meta.url && /^https?:\/\//.test(meta.url) && <a href={meta.url} target="_blank" rel="noreferrer" aria-label="Abrir el enlace" className="text-muted-foreground hover:text-foreground"><ExternalLink className="size-4" /></a>}</span>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">Resumen<Input {...campo('resumen')} placeholder="Una línea: de qué trata" /></label>
        {d && (
          <div className="flex flex-col gap-1.5 border-t pt-3">
            <Button variant="outline" size="sm" onClick={activar}>{d.activo ? <><EyeOff /> Desactivar</> : <><CheckCircle2 /> Activar</>}</Button>
            <Button variant="ghost" size="sm" className="text-red-700 hover:text-red-800" onClick={eliminar}><Trash2 /> Enviar a la papelera</Button>
          </div>
        )}
        {d && <p className="text-[0.6875rem] leading-snug text-muted-foreground">Actualizado {fecha(d.actualizado)} por {d.actualizado_por ?? '—'}{d.archivo_original ? ` · original: ${d.archivo_original.replace('_originales/', '')}` : ''}</p>}
        {registro.length > 0 && (
          <details className="text-xs">
            <summary className="flex cursor-pointer items-center gap-1.5 font-medium"><History className="size-3.5" aria-hidden /> Registro ({registro.length})</summary>
            <ul className="mt-2 space-y-1.5 text-muted-foreground">
              {registro.slice(0, 30).map((r, i) => <li key={i}><span className="tabular-nums">{fecha(r.fecha)}</span><br /><span className="text-foreground">{r.usuario}</span> · {ACCION[r.accion]}{r.campos?.length ? `: ${r.campos.join(', ')}` : ''}</li>)}
            </ul>
          </details>
        )}
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ panel */
export function PanelKB({ rol }: { rol: Rol }) {
  const [lista, setLista] = useState<ListaKb | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [tipo, setTipo] = useState('');
  const [vis, setVis] = useState('');
  const [sel, setSel] = useState<DocKbTexto | 'nuevo' | null>(null);
  const [clave, setClave] = useState(''); // fija mientras se edita: crear un documento nuevo no recarga el editor
  const [indice, setIndice] = useState<EstadoKb | null>(null);

  const leer = useCallback(() => api.kb.listar(rol).then((l) => { setLista(l); setIndice(l.indice); setError(null); }).catch((e) => setError(mensaje(e))), [rol]);
  useEffect(() => { leer(); }, [leer]);
  useEffect(() => {
    if (!indice || !['indexando', 'esperando_modelo'].includes(indice.estado)) return;
    const t = setInterval(() => api.kb.estado(rol).then((e) => { setIndice(e); if (e.estado === 'al_dia') leer(); }).catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [indice, rol, leer]);

  const abrir = (id: string) => api.kb.obtener(rol, id).then((d) => { setSel(d); setClave(d.id); }).catch((e) => setError(mensaje(e)));
  // Tras un guardado se refresca la lista sin recargar el editor (la key del editor es el id).
  const alCambiar = useCallback((d: DocKbTexto) => {
    setLista((l) => (l ? { ...l, documentos: l.documentos.some((x) => x.id === d.id) ? l.documentos.map((x) => (x.id === d.id ? d : x)) : [...l.documentos, d], total: l.documentos.some((x) => x.id === d.id) ? l.total : l.total + 1 } : l));
    setSel((s) => (s === 'nuevo' ? d : s));
    api.kb.estado(rol).then(setIndice).catch(() => {});
  }, [rol]);

  const docs: DocKb[] = (lista?.documentos ?? []).filter((d) => (!tipo || d.tipo === tipo) && (!vis || d.visibilidad === vis)
    && (!q || sinTildes(`${d.titulo} ${d.fuente ?? ''} ${d.resumen ?? ''}`).includes(sinTildes(q))));
  const selId = sel && sel !== 'nuevo' ? sel.id : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">Normas, guías, planes y protocolos con los que responde el Asistente, citando la fuente. Ciudadanía solo ve los públicos. Todo se guarda solo, queda en el registro y el índice se actualiza en segundos.</p>
        <div className="flex items-center gap-2">
          <ChipIndice e={indice} />
          <Button variant="outline" size="sm" onClick={() => api.kb.reindexar(rol).then(setIndice).then(leer).catch((e) => setError(mensaje(e)))}><RefreshCw /> Reindexar</Button>
        </div>
      </div>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">No se pudo leer la base de conocimiento: {error}</p>}
      {!lista && !error && <p className="text-sm text-muted-foreground" aria-busy="true">Cargando documentos…</p>}

      {lista && (
        <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <section aria-label="Documentos" className="flex min-w-0 flex-col gap-3">
            <Subir rol={rol} opciones={lista.opciones} alGuardar={(d) => { setSel(d); setClave(d.id); leer(); }} />
            <label className="relative">
              <span className="sr-only">Buscar</span>
              <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por título o fuente" className="pl-7" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <select aria-label="Tipo" className={campoCls} value={tipo} onChange={(e) => setTipo(e.target.value)}>
                <option value="">Todos los tipos</option>{lista.opciones.tipos.map((t) => <option key={t} value={t}>{TIPO[t]}</option>)}
              </select>
              <select aria-label="Visibilidad" className={campoCls} value={vis} onChange={(e) => setVis(e.target.value)}>
                <option value="">Toda visibilidad</option><option value="publica">Pública</option><option value="interna">Interna</option>
              </select>
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{docs.length} de {lista.total}</span>
              <Button variant="ghost" size="sm" className="h-7" onClick={() => { setSel('nuevo'); setClave(`nuevo-${Date.now()}`); }}><FilePlus2 /> Escribir uno</Button>
            </div>
            <ul className="divide-y rounded-xl border">
              {docs.map((d) => (
                <li key={d.id}>
                  <button type="button" onClick={() => abrir(d.id)} aria-current={selId === d.id ? 'true' : undefined}
                    className={cn('flex w-full flex-col gap-0.5 px-3 py-2 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted/60', selId === d.id && 'bg-black/[0.05] dark:bg-white/[0.06]', !d.activo && 'opacity-60')}>
                    <span className="flex items-start gap-2">
                      <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-snug font-medium">{d.titulo}</span>
                      {d.indexado === true && <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-acento" aria-label="En el índice" />}
                      {d.indexado === false && <CircleDashed className="mt-0.5 size-3.5 shrink-0 text-amber-600" aria-label="Pendiente de indexar" />}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                      <span>{TIPO[d.tipo]}</span>·<Visibilidad v={d.visibilidad} />
                      {d.vigencia !== 'vigente' && <>· <span className="text-amber-700">{VIGENCIA[d.vigencia]}</span></>}
                      {!d.activo && <>· <span>Desactivado</span></>}
                    </span>
                  </button>
                </li>
              ))}
              {!docs.length && <li className="px-3 py-6 text-center text-sm text-muted-foreground">Ningún documento con esos filtros.</li>}
            </ul>
          </section>

          <section aria-label="Documento" className="min-w-0">
            {sel ? (
              <Documento key={clave} rol={rol} doc={sel === 'nuevo' ? null : sel} opciones={lista.opciones}
                alCambiar={alCambiar} alEliminar={() => { setSel(null); leer(); }} />
            ) : (
              <div className="flex h-full min-h-64 flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-center text-sm text-muted-foreground">
                <BookOpen className="size-6" aria-hidden />
                <p>Elija un documento para editarlo como en Notion<br />(escriba «/» para insertar títulos, listas o tablas), o suba uno nuevo.</p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
