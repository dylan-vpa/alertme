// Tema claro u oscuro de la app y del login: el que guardó la landing (localStorage «tema»: 'oscuro' | 'claro'),
// o el del sistema. La landing emite el evento «tema» al cambiarlo.
import { useEffect, useState } from 'react';

function leer() {
  try {
    const t = localStorage.getItem('tema');
    if (t === 'oscuro' || t === 'dark') return true;
    if (t === 'claro' || t === 'light') return false;
  } catch { /* sin almacenamiento */ }
  return matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Guarda el tema elegido y avisa a las demás vistas abiertas. */
export function fijarTema(oscuro: boolean) {
  try { localStorage.setItem('tema', oscuro ? 'oscuro' : 'claro'); } catch { /* sin almacenamiento */ }
  window.dispatchEvent(new Event('tema'));
}

export function useTemaOscuro() {
  const [oscuro, setOscuro] = useState(leer);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const cambio = () => setOscuro(leer());
    mq.addEventListener('change', cambio);
    window.addEventListener('storage', cambio);
    window.addEventListener('tema', cambio);
    return () => { mq.removeEventListener('change', cambio); window.removeEventListener('storage', cambio); window.removeEventListener('tema', cambio); };
  }, []);
  useEffect(() => { document.documentElement.classList.toggle('dark', oscuro); }, [oscuro]);
  return oscuro;
}
