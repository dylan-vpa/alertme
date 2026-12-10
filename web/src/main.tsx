import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import PaginaLogin from './components/PaginaLogin';
import { TooltipProvider } from './components/ui/tooltip';

// Rutas: /app/login (ingreso del equipo; /login redirige ahí) y /app (la app del equipo; sin sesión va al ingreso, salvo DEMO=1).
const ruta = window.location.pathname.replace(/\/+$/, '');
if (ruta === '/login') window.history.replaceState(null, '', '/app/login' + window.location.search);
const esLogin = ruta === '/login' || ruta === '/app/login';

createRoot(document.getElementById('root')!).render(<StrictMode><TooltipProvider delayDuration={200}>{esLogin ? <PaginaLogin /> : <App />}</TooltipProvider></StrictMode>);

// PWA: el service worker (solo app shell, nunca /api) se registra únicamente en el build de producción.
// Los navegadores embebidos (Electron, como el panel de Claude) no registran service workers: se omite para no ensuciar la consola.
const embebido = /Electron|Claude\//.test(navigator.userAgent);
if (import.meta.env.PROD && 'serviceWorker' in navigator && !embebido) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
