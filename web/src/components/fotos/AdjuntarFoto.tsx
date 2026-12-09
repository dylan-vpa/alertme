import { useEffect, useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { comprimirFoto } from '@/lib/fotos';

export function AdjuntarFoto({ foto, alCambiar, deshabilitado = false }: {
  foto: Blob | null;
  alCambiar: (foto: Blob | null) => void;
  deshabilitado?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [previa, setPrevia] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!foto) { setPrevia(''); return; }
    const url = URL.createObjectURL(foto);
    setPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [foto]);

  async function elegir(archivo?: File) {
    if (!archivo) return;
    setError('');
    setOcupado(true);
    try {
      alCambiar(await comprimirFoto(archivo));
    } catch (e) {
      setError(e instanceof Error && e.name !== 'InvalidStateError' ? e.message : 'No pudimos abrir la foto.');
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="space-y-2">
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
        onChange={(e) => { const archivo = e.currentTarget.files?.[0]; e.currentTarget.value = ''; void elegir(archivo); }} />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={ocupado || deshabilitado} onClick={() => input.current?.click()}>
          <Paperclip aria-hidden /> {ocupado ? 'Preparando foto…' : foto ? 'Cambiar foto' : 'Adjuntar foto'}
        </Button>
        {foto && <Button type="button" variant="ghost" disabled={ocupado || deshabilitado} onClick={() => alCambiar(null)}>
          <X aria-hidden /> Quitar foto
        </Button>}
      </div>
      <p className="text-xs text-muted-foreground">Se borran los metadatos de la foto, incluida su ubicación.</p>
      {foto && previa && <img src={previa} alt="Vista previa de la foto adjunta" className="max-h-52 max-w-full rounded-md object-contain" />}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
