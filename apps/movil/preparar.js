import { execFileSync } from 'node:child_process';
import { access, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { esIpLan } from './lan.js';

const app = import.meta.dirname;
const web = path.resolve(app, '../../web');
const salida = path.join(app, 'dist');
const ips = [...new Set((process.env.ALERTME_LAN_IPS || '').split(',').map((ip) => ip.trim()).filter(Boolean))];
if (!ips.every(esIpLan)) throw new Error('ALERTME_LAN_IPS solo admite direcciones IPv4 privadas separadas por comas.');
if (ips.length && process.env.ALERTME_PRODUCCION === '1') throw new Error('La compilación de producción requiere HTTPS.');

const vite = path.join(web, 'node_modules/vite/bin/vite.js');
execFileSync(process.execPath, [vite, 'build', '--mode', 'movil', '--outDir', salida, '--emptyOutDir'], {
  cwd: web, stdio: 'inherit', env: {
    ...process.env, ALERTME_LAN_IPS: ips.join(','),
    ALERTME_LAN_CSP: ips.map((ip) => `http://${ip}:*`).join(' '),
  },
});
await rename(path.join(salida, 'movil.html'), path.join(salida, 'index.html'));

const android = path.join(app, 'android/app/src/main');
if (await access(android).then(() => true, () => false)) {
  const dominios = ips.map((ip) => `    <domain includeSubdomains="false">${ip}</domain>`).join('\n');
  const excepciones = ips.length ? `\n  <domain-config cleartextTrafficPermitted="true">\n${dominios}\n  </domain-config>` : '';
  await writeFile(path.join(android, 'res/xml/alertme_red.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<network-security-config>\n  <base-config cleartextTrafficPermitted="false" />${excepciones}\n</network-security-config>\n`);
}
