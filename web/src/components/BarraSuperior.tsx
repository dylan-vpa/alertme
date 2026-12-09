import { useEffect, useState } from 'react';
import { Building2, Users } from 'lucide-react';
import { api, useFuente } from '@/lib/api';
import type { Estado, Rol } from '@/lib/types';
import { cn } from '@/lib/utils';

export type Vista = 'mapa' | 'prioridad' | 'plan' | 'indicadores' | 'lluvia';
export const VISTAS: { id: Vista; nombre: string; soloFuncionario?: boolean }[] = [
  { id: 'mapa', nombre: 'Mapa' },
  { id: 'prioridad', nombre: 'Prioridades', soloFuncionario: true },
  { id: 'plan', nombre: 'Plan por zona' },
  { id: 'indicadores', nombre: 'Indicadores' },
  { id: 'lluvia', nombre: 'Alerta por lluvia' },
];

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="9" fill="#132841" />
      <path d="M5.5 22c4.2-7.4 8.3-10.6 10.5-10.6S22.3 14.6 26.5 22" fill="none" stroke="#5ee6c0" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M9 25.5h14" stroke="#5ee6c0" strokeOpacity=".4" strokeWidth="2" strokeLinecap="round" />
      <circle cx="16" cy="11.4" r="2.6" fill="#f6c945" />
    </svg>
  );
}

function ChipIA({ rol }: { rol: Rol }) {
  const [estado, setEstado] = useState<Estado | null>(null);
  const fuente = useFuente();
  useEffect(() => {
    let vivo = true;
    const leer = () => api.estado(rol).then((e) => vivo && setEstado(e));
    leer();
    const t = setInterval(leer, 15000);
    return () => { vivo = false; clearInterval(t); };
  }, [rol]);
  const ok = (v: unknown) => v === true || v === 'listo' || v === 'ok' || (typeof v === 'object' && v != null && (v as { listo?: boolean }).listo === true);
  const llm = estado && ok(estado.ia.llm);
  const tono = fuente === 'respaldo' ? 'apagado' : llm ? 'listo' : estado ? 'cargando' : 'apagado';
  const detalle = fuente === 'respaldo' ? 'API sin conexión: datos de respaldo' : llm ? 'Modelo cargado en este equipo' : 'Cargando el modelo local';
  return (
    <div className="group relative hidden items-center gap-2 rounded-full border border-menta/25 bg-menta/[.07] py-1 pr-3 pl-2 text-[13px] sm:flex" title={detalle}>
      <span className="relative flex size-2.5 items-center justify-center">
        {tono === 'listo' && <span className="absolute inset-0 animate-ping rounded-full bg-menta/60 [animation-duration:2.4s]" />}
        <span className={cn('relative size-2 rounded-full', tono === 'listo' ? 'bg-menta' : tono === 'cargando' ? 'animate-pulso bg-alerta' : 'bg-tinta-3')} />
      </span>
      <span className="text-tinta">IA local · QVAC · sin internet</span>
      <span className="pointer-events-none absolute top-full right-0 z-50 mt-2 w-60 rounded-lg border border-white/10 bg-noche-800 p-3 text-xs text-tinta-2 opacity-0 shadow-xl transition-opacity group-hover:opacity-100">
        <span className="block font-medium text-tinta">{detalle}</span>
        Las explicaciones se generan con Qwen3 1.7B corriendo en este computador, sin enviar datos a la nube.
        {estado?.datos && <span className="mt-1 block num">{estado.datos.inmuebles} inmuebles · {estado.datos.zonas} zonas</span>}
      </span>
    </div>
  );
}

export function BarraSuperior({ rol, setRol, vista, setVista }: { rol: Rol; setRol: (r: Rol) => void; vista: Vista; setVista: (v: Vista) => void }) {
  const vistas = VISTAS.filter((v) => rol === 'funcionario' || !v.soloFuncionario);
  return (
    <header className="relative z-30 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-white/6 bg-noche-900/95 px-4 py-2 backdrop-blur xl:h-16 xl:flex-nowrap xl:py-0 xl:px-5">
      <div className="flex items-center gap-2.5">
        <Logo />
        <div className="leading-tight">
          <div className="titulo text-[17px] font-semibold">Territorio Previene</div>
          <div className="hidden text-xs text-tinta-3 md:block">Prevención del riesgo, Barranquilla</div>
        </div>
      </div>

      <nav className="order-last -mx-1 flex w-full min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] xl:order-none xl:mx-0 xl:ml-2 xl:w-auto xl:flex-1" aria-label="Secciones">
        {vistas.map((v) => (
          <button key={v.id} onClick={() => setVista(v.id)} aria-current={vista === v.id ? 'page' : undefined}
            className={cn('relative h-9 shrink-0 rounded-lg px-3 text-sm transition-colors',
              vista === v.id ? 'bg-menta/10 text-menta font-medium' : 'text-tinta-2 hover:bg-white/[.04] hover:text-tinta')}>
            {v.nombre}
          </button>
        ))}
      </nav>

      <div className="ml-auto xl:ml-0"><ChipIA rol={rol} /></div>

      <div role="radiogroup" aria-label="Rol" className="flex shrink-0 rounded-xl border border-white/8 bg-noche-950/60 p-1">
        {([['funcionario', 'Funcionario', Building2], ['publico', 'Consulta pública', Users]] as const).map(([id, txt, Icono]) => (
          <button key={id} role="radio" aria-checked={rol === id} onClick={() => setRol(id)}
            className={cn('flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] transition-all',
              rol === id ? 'bg-noche-700 text-tinta shadow-[inset_0_1px_0_rgb(255_255_255/.06)]' : 'text-tinta-3 hover:text-tinta-2')}>
            <Icono className={cn('size-3.5', rol === id && 'text-menta')} />
            <span className="hidden sm:inline">{txt}</span>
          </button>
        ))}
      </div>
    </header>
  );
}
