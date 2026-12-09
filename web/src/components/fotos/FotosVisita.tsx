import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  consultarFoto, consultarImagenFoto, guardarRevisionFoto, listarFotosVisita, obtenerUbicacionFoto, subirFoto,
  type Foto, type ResultadoFoto,
} from '@/lib/fotos';
import { AdjuntarFoto } from './AdjuntarFoto';
import { AnalisisFoto } from './AnalisisFoto';

export function FotosVisita({ rol, idInmueble, fotoId, alGuardar, historial = false }: {
  rol: 'campo' | 'funcionario';
  idInmueble: string;
  fotoId?: string;
  alGuardar?: (id: string) => void;
  historial?: boolean;
}) {
  const [id, setId] = useState(fotoId);
  const [imagen, setImagen] = useState<Blob | null>(null);
  const [urlGuardada, setUrlGuardada] = useState('');
  const [foto, setFoto] = useState<Foto | null>(null);
  const [compartir, setCompartir] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState('');
  const [anteriores, setAnteriores] = useState<{ id: string; fecha: string }[]>([]);

  useEffect(() => {
    if (!historial) return;
    const ctl = new AbortController();
    listarFotosVisita(idInmueble, rol, ctl.signal).then(setAnteriores).catch((e: Error) => {
      if (!ctl.signal.aborted) setError(e.message);
    });
    return () => ctl.abort();
  }, [historial, idInmueble, rol]);

  useEffect(() => {
    if (!id) return;
    const ctl = new AbortController();
    let reloj: ReturnType<typeof setTimeout>;
    let url: string | undefined;
    async function actualizar() {
      try {
        const actual = await consultarFoto(id!, rol, ctl.signal);
        if (ctl.signal.aborted) return;
        setFoto(actual);
        if ('estado' in actual.analisis && actual.analisis.estado === 'en_proceso')
          reloj = setTimeout(() => void actualizar(), 1500);
      } catch (e) {
        if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : 'No pudimos consultar la foto.');
      }
    }
    void actualizar();
    consultarImagenFoto(id, rol, ctl.signal).then((blob) => {
      if (ctl.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setUrlGuardada(url);
    }).catch((e: Error) => { if (!ctl.signal.aborted) setError(e.message); });
    return () => {
      ctl.abort();
      clearTimeout(reloj);
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, rol]);

  async function subir() {
    if (!imagen) return;
    setSubiendo(true);
    setError('');
    try {
      const ubicado = compartir ? await obtenerUbicacionFoto() : undefined;
      const guardada = await subirFoto(imagen, rol, idInmueble, ubicado);
      setFoto(guardada);
      setId(guardada.id);
      setImagen(null);
      setAnteriores((previas) => [{ id: guardada.id, fecha: guardada.fecha }, ...previas].slice(0, 20));
      alGuardar?.(guardada.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar la foto.');
    } finally {
      setSubiendo(false);
    }
  }

  async function revisar(resultado?: ResultadoFoto) {
    if (id) setFoto(await guardarRevisionFoto(id, rol, resultado));
  }

  return (
    <section aria-label="Foto de la visita" className="space-y-3">
      <h3 className="text-sm font-semibold">Foto de la visita</h3>
      {historial && anteriores.length > 0 && (
        <label className="grid gap-1 text-sm">
          Fotos del inmueble
          <select value={id ?? ''} className="rounded-md border bg-background p-2" disabled={subiendo}
            onChange={(e) => { setId(e.target.value || undefined); setFoto(null); setUrlGuardada(''); setError(''); }}>
            <option value="">Adjuntar una foto nueva</option>
            {anteriores.map((anterior) => <option key={anterior.id} value={anterior.id}>{new Date(anterior.fecha).toLocaleString('es-CO')}</option>)}
          </select>
        </label>
      )}
      {!id && (
        <>
          <AdjuntarFoto foto={imagen} alCambiar={setImagen} deshabilitado={subiendo} />
          {imagen && (
            <>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={compartir} disabled={subiendo} onChange={(e) => setCompartir(e.target.checked)} />
                Compartir mi ubicación actual con el equipo
              </label>
              <Button type="button" onClick={() => void subir()} disabled={subiendo}>{subiendo ? 'Guardando…' : 'Guardar foto'}</Button>
            </>
          )}
        </>
      )}
      {urlGuardada && <img src={urlGuardada} alt="Foto guardada de la visita" className="max-h-64 max-w-full rounded-md object-contain" />}
      {foto && <AnalisisFoto key={foto.id} foto={foto} alRevisar={revisar} />}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </section>
  );
}
