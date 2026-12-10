// Correo de alertas con Resend (https://resend.com). Solo transporte: no hay IA de terceros.
// Variables: RESEND_API_KEY, NOTIF_CORREO_REMITENTE (por defecto «AlertMe <onboarding@resend.dev>», el dominio de
// prueba de Resend, que solo entrega al correo dueño de la cuenta) y NOTIF_CORREOS_PRUEBA (lista blanca, separada por comas).
// En modo prueba solo se escribe a la lista blanca; en modo real también (no hay correos de ciudadanos guardados todavía).
import { configurarNotificaciones } from '../notificaciones/proveedores.js';

const CORREO = /^[^\s@<>,;"]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,}$/i;

export function configuracionCorreo(env = process.env) {
  const clave = String(env.RESEND_API_KEY ?? '').trim();
  const destinos = String(env.NOTIF_CORREOS_PRUEBA ?? '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => CORREO.test(s));
  return {
    activo: /^re_[\w-]{10,}$/.test(clave) && destinos.length > 0,
    clave, destinos: [...new Set(destinos)].slice(0, 10),
    remitente: String(env.NOTIF_CORREO_REMITENTE ?? '').trim() || 'AlertMe <onboarding@resend.dev>',
  };
}

const escapar = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const COLOR = { critico: '#b91c1c', alto: '#c2410c', medio: '#a16207', bajo: '#15803d' };

/** Plantilla HTML (tablas e inline CSS, para que se vea bien en Gmail, Outlook y el celular). */
export function plantillaAlerta({ titulo, texto, nivel, zona, url, prueba }) {
  const color = COLOR[nivel] ?? '#1d4ed8';
  const parrafos = String(texto).replace(/[*_]/g, '').split(/\n+/).filter(Boolean)
    .map((p) => `<p style="margin:0 0 12px;font-size:16px;line-height:1.5;color:#1f2937">${escapar(p)}</p>`).join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapar(titulo)}</title></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb">
<tr><td style="background:${color};padding:20px 24px;color:#ffffff">
<div style="font-size:13px;letter-spacing:.08em;text-transform:uppercase;opacity:.9">AlertMe · Gestión del Riesgo de Barranquilla${prueba ? ' · PRUEBA' : ''}</div>
<div style="font-size:22px;font-weight:700;margin-top:6px">${escapar(titulo)}</div>
${zona ? `<div style="font-size:14px;margin-top:4px;opacity:.95">${escapar(zona)}${nivel ? ` · riesgo ${escapar(nivel)}` : ''}</div>` : ''}
</td></tr>
<tr><td style="padding:24px">${parrafos}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 4px"><tr>
<td style="background:#dc2626;border-radius:10px"><a href="tel:123" style="display:inline-block;padding:12px 20px;color:#ffffff;font-weight:700;text-decoration:none;font-size:16px">Emergencia: llame al 123</a></td>
${url ? `<td style="width:8px"></td><td style="border:1px solid #d1d5db;border-radius:10px"><a href="${escapar(url)}" style="display:inline-block;padding:11px 18px;color:#111827;text-decoration:none;font-size:15px">Ver en AlertMe</a></td>` : ''}
</tr></table></td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;line-height:1.5">
Recibe este correo porque está en la lista de avisos de AlertMe.${prueba ? ' Este es un envío de prueba: solo llega al equipo.' : ''}
</td></tr></table></td></tr></table></body></html>`;
}

/** Envía un correo por la API de Resend. Devuelve el id del envío. */
export async function enviarCorreo(c, { para, asunto, html, texto }, fetchImpl = globalThis.fetch) {
  const r = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.clave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: c.remitente, to: para, subject: asunto, html, text: texto }),
    signal: AbortSignal.timeout(15_000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.message ?? `Resend respondió ${r.status}`), { status: r.status });
  return j.id;
}

/** Alerta del ciclo por correo a la lista blanca. Devuelve cuántos correos se aceptaron. */
export async function alertaCorreo({ titulo, texto, nivel, zona, url }, { env = process.env, fetchImpl } = {}) {
  const c = configuracionCorreo(env);
  if (!c.activo) return 0;
  const prueba = configurarNotificaciones(env).modo === 'prueba';
  const asunto = `${prueba ? '[PRUEBA] ' : ''}${titulo}`.slice(0, 120);
  const textoPlano = String(texto).replace(/[*_]/g, '');
  let n = 0;
  for (const para of c.destinos) {
    try { await enviarCorreo(c, { para, asunto, html: plantillaAlerta({ titulo, texto, nivel, zona, url, prueba }), texto: textoPlano }, fetchImpl); n += 1; }
    catch (e) { console.error('[correo] no se pudo enviar:', e.message); }
  }
  return n;
}
