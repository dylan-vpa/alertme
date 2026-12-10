// Una ventana con varias vistas en pestañas (por ejemplo «Plan»: por zona y territorial). La pestaña inicial puede
// venir en params.vista (así se abren desde el chat o la paleta). Cada vista se desplaza por su cuenta.
import { useEffect, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { PropsPanel } from '@/lib/paneles';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';

export type Pestana = { id: string; titulo: string; icono: LucideIcon; contenido: ReactNode };

export function VentanaPestanas({ params, pestanas, etiqueta }: { params: PropsPanel['params']; pestanas: Pestana[]; etiqueta: string }) {
  const pedida = typeof params.vista === 'string' && pestanas.some((p) => p.id === params.vista) ? params.vista : pestanas[0].id;
  const [vista, setVista] = useState(pedida);
  useEffect(() => { setVista(pedida); }, [pedida]);
  if (pestanas.length === 1) return <>{pestanas[0].contenido}</>;
  return (
    <Tabs value={vista} onValueChange={setVista} className="absolute inset-0 flex flex-col gap-0">
      <div className="shrink-0 border-b px-3 py-2">
        <TabsList aria-label={etiqueta}>
          {pestanas.map(({ id, titulo, icono: Icono }) => <TabsTrigger key={id} value={id}><Icono aria-hidden /> {titulo}</TabsTrigger>)}
        </TabsList>
      </div>
      {pestanas.map(({ id, contenido }) => (
        <TabsContent key={id} value={id} className="relative min-h-0 flex-1">
          <div className="scroll-fino absolute inset-0 overflow-y-auto overscroll-contain">{contenido}</div>
        </TabsContent>
      ))}
    </Tabs>
  );
}
