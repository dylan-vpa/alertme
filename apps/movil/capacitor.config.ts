import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'co.alertme.ciudadania',
  appName: 'AlertMe',
  webDir: 'dist',
  server: { androidScheme: 'https', cleartext: false },
  // Android autoriza HTTP únicamente para las IP del recurso de red generado.
  android: { allowMixedContent: Boolean(process.env.ALERTME_LAN_IPS?.trim()) },
  plugins: { LocalNotifications: { smallIcon: 'ic_stat_alertme', iconColor: '#0a1628' } },
};
export default config;
