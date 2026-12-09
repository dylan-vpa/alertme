import { LocalNotifications } from '@capacitor/local-notifications';

export async function habilitarAvisos() {
  const permiso = await LocalNotifications.requestPermissions();
  return permiso.display === 'granted';
}

export async function avisar(resumen, nueva) {
  const permiso = await LocalNotifications.checkPermissions();
  if (permiso.display !== 'granted') return false;
  const ejercicio = resumen.nota?.includes('demo');
  await LocalNotifications.schedule({ notifications: [{
    id: 1,
    title: ejercicio ? `Ejercicio de lluvia en ${resumen.barrio}` : `Alerta de lluvia en ${resumen.barrio}`,
    body: nueva.lluvia.accion ?? 'Consulta las recomendaciones para tu barrio en AlertMe.',
  }] });
  return true;
}
