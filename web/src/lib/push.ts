import { cabecerasCsrf } from './sesion';

/** Notificaciones push (Web Push): el navegador o la app instalada las muestran aunque AlertMe esté cerrado. */
export const pushDisponible = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const b64aBytes = (b64: string) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

async function registro() {
  return (await navigator.serviceWorker.getRegistration('/')) ?? navigator.serviceWorker.register('/sw.js');
}

export async function suscritoPush() {
  if (!pushDisponible()) return false;
  const r = await navigator.serviceWorker.getRegistration('/');
  return !!(await r?.pushManager.getSubscription());
}

/** Pide permiso, se suscribe y registra el dispositivo. `funcionario`: avisos del equipo; `ciudadano`: alertas de su barrio. */
export async function activarPush(ambito: 'funcionario' | 'ciudadano', barrio?: string) {
  if (!pushDisponible()) throw new Error('Este navegador no admite notificaciones. En iPhone, agregue AlertMe a la pantalla de inicio primero.');
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') throw new Error('Las notificaciones están bloqueadas para este sitio. Actívelas en la configuración del navegador.');
  const { publica } = await (await fetch('/api/push/clave')).json();
  const reg = await registro();
  await navigator.serviceWorker.ready;
  const suscripcion = (await reg.pushManager.getSubscription())
    ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(publica) });
  const r = await fetch('/api/push/suscribir', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(ambito === 'funcionario' ? { 'X-Rol': 'funcionario', ...cabecerasCsrf() } : {}) },
    body: JSON.stringify({ suscripcion: suscripcion.toJSON(), ambito, barrio }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? 'No se pudo activar las notificaciones.');
  return j as { ok: true; modo: 'prueba' | 'real'; barrio: string | null };
}

export async function desactivarPush() {
  const reg = await navigator.serviceWorker.getRegistration('/');
  const s = await reg?.pushManager.getSubscription();
  if (!s) return;
  await fetch('/api/push/baja', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: s.endpoint }) }).catch(() => {});
  await s.unsubscribe();
}

export async function probarPush() {
  const r = await fetch('/api/push/probar', { method: 'POST', headers: { 'X-Rol': 'funcionario', ...cabecerasCsrf() } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? 'No se pudo enviar la prueba.');
  return j as { enviados: number; fallidos: number };
}
