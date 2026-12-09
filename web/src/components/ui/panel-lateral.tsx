import type { ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './sheet';

// Panel de detalle a la derecha (Sheet de shadcn). En móvil ocupa todo el ancho.
export function PanelLateral({ abierto, alCerrar, titulo, descripcion, children }: {
  abierto: boolean; alCerrar: () => void; titulo: ReactNode; descripcion?: ReactNode; children: ReactNode;
}) {
  return (
    <Sheet open={abierto} onOpenChange={(o) => !o && alCerrar()}>
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[560px]">
        <SheetHeader className="border-b px-6 pt-5 pb-4 pr-12">
          <SheetTitle asChild><div>{titulo}</div></SheetTitle>
          {descripcion ? <SheetDescription asChild><div>{descripcion}</div></SheetDescription> : <SheetDescription className="sr-only">Detalle</SheetDescription>}
        </SheetHeader>
        <div className="relative min-h-0 flex-1 overflow-y-auto">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
