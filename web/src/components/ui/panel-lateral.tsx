import type { ReactNode } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './sheet';

// Panel de detalle a la derecha (Sheet de shadcn). En móvil ocupa todo el ancho.
export function PanelLateral({ abierto, alCerrar, titulo, descripcion, children }: {
  abierto: boolean; alCerrar: () => void; titulo: ReactNode; descripcion?: ReactNode; children: ReactNode;
}) {
  return (
    <Sheet open={abierto} onOpenChange={(o) => !o && alCerrar()}>
      <SheetContent side="right" className="w-full gap-0 overflow-hidden p-0 data-[side=right]:w-full data-[side=right]:sm:inset-y-3 data-[side=right]:sm:right-3 data-[side=right]:sm:h-auto data-[side=right]:sm:w-[calc(100%-1.5rem)] data-[side=right]:sm:max-w-[560px] data-[side=right]:sm:rounded-xl data-[side=right]:sm:border">
        <SheetHeader className="px-6 pt-5 pb-3 pr-12">
          <SheetTitle asChild><div>{titulo}</div></SheetTitle>
          {descripcion ? <SheetDescription asChild><div>{descripcion}</div></SheetDescription> : <SheetDescription className="sr-only">Detalle</SheetDescription>}
        </SheetHeader>
        <div className="scroll-fino relative min-h-0 flex-1 overflow-y-auto">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
