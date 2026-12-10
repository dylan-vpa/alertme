import { useState, type ReactNode } from 'react';
import { FileDown, Loader2 } from 'lucide-react';
import type { Rol } from '@/lib/types';
import { descargarDocumento } from '@/lib/documentos';
import { Boton } from './boton';

/** Botón que descarga un documento en PDF (ver lib/documentos.ts). Muestra el avance y el error, si lo hay. */
export function BotonDescarga({ ruta, rol, nombre, cuerpo, children, variante = 'secundario', className, disabled }: {
  ruta: string; rol: Rol; nombre: string; cuerpo?: Record<string, unknown>; children: ReactNode;
  variante?: 'primario' | 'secundario'; className?: string; disabled?: boolean;
}) {
  const [estado, setEstado] = useState<'listo' | 'armando' | 'error'>('listo');
  const [error, setError] = useState('');
  const bajar = async () => {
    setEstado('armando');
    try { await descargarDocumento(ruta, rol, nombre, cuerpo); setEstado('listo'); }
    catch (e) { setError((e as Error).message); setEstado('error'); }
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Boton variante={variante} tam="sm" className={className} disabled={disabled || estado === 'armando'} onClick={bajar}>
        {estado === 'armando' ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}
        {estado === 'armando' ? 'Armando el PDF…' : children}
      </Boton>
      {estado === 'error' && <span role="alert" className="text-xs text-critico">{error}</span>}
    </span>
  );
}
