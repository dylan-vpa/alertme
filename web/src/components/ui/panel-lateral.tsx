import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';

export function PanelLateral({ abierto, alCerrar, titulo, descripcion, children }: {
  abierto: boolean; alCerrar: () => void; titulo: ReactNode; descripcion?: ReactNode; children: ReactNode;
}) {
  return (
    <Dialog.Root open={abierto} onOpenChange={(o) => !o && alCerrar()}>
      <Dialog.Portal>
        <Dialog.Overlay className="velo fixed inset-0 z-40 bg-noche-950/35" />
        <Dialog.Content className="panel-sheet fixed right-0 top-0 z-50 flex h-full w-full max-w-[560px] flex-col border-l border-white/8 bg-noche-900 shadow-[-24px_0_60px_-20px_rgb(0_0_0/.6)] focus:outline-none">
          <div className="flex items-start justify-between gap-4 border-b border-white/6 px-6 pt-5 pb-4">
            <div className="min-w-0">
              <Dialog.Title asChild><div>{titulo}</div></Dialog.Title>
              {descripcion ? <Dialog.Description asChild><div>{descripcion}</div></Dialog.Description> : <Dialog.Description className="sr-only">Detalle</Dialog.Description>}
            </div>
            <Dialog.Close className="-mr-2 rounded-lg p-2 text-tinta-3 hover:bg-white/5 hover:text-tinta" aria-label="Cerrar">
              <X className="size-5" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
