import { LocalNotifications } from '@capacitor/local-notifications';

export async function habilitarAvisos() {
  const permiso = await LocalNotifications.requestPermissions();
  return permiso.display === 'granted';
}

export async function avisar(resumen, nueva) {
  const permiso = await LocalNotifications.checkPermissions();
  if (permiso.display !== 'granted') return false;
  await LocalNotifications.schedule({ notifications: [{
    id: 1,
    title: `Alerta de lluvia en ${resumen.barrio}`,
    body: nueva.lluvia.accion ?? 'Consulta las recomendaciones para tu barrio en AlertMe.',
  }] });
  return true;
}
