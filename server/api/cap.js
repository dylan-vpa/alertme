// Exportación de la alerta por lluvia en CAP 1.2 (OASIS Common Alerting Protocol).
// Estándar: http://docs.oasis-open.org/emergency/cap/v1.2/CAP-v1.2-os.html
//  - namespace urn:oasis:names:tc:emergency:cap:1.2
//  - <alert>: identifier, sender, sent, status, msgType, scope, [note], [info]*  (en ese orden)
//  - <info>: language, category, event, urgency, severity, certainty, [effective], [senderName],
//            headline, description, instruction, area  (en ese orden)
//  - fechas con desfase numérico (sin "Z"); polígono = pares "lat,lon" separados por espacios,
//    mínimo 4 pares y el primero igual al último.
//  - identifier y sender sin espacios, comas, "<" ni "&".
// Es agregada por zona (sin datos personales): la pueden pedir los dos roles.
// Si ninguna zona está en alerta, se responde un <alert> válido SIN <info> (info es opcional,
// minOccurs=0) con una <note> que lo explica. Así el consumidor siempre recibe XML.
import { alertasLluvia } from './alertas.js';

export const CAP_SENDER = 'territorio-previene@local'; // supuesto nuestro: no hay remitente institucional
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (n) => String(n).replace('.', ',');

/** Fecha en hora de Colombia (UTC−5, sin horario de verano) con desfase -05:00, como pide CAP. */
export function isoColombia(d = new Date()) {
  const t = new Date(d.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 19);
  return `${t}-05:00`;
}
/** '2026-09-20 13:00' (hora local del sample) → '2026-09-20T13:00:00-05:00'. */
const fechaLocal = (fh) => (fh ? `${fh.replace(' ', 'T')}:00-05:00` : null);

/** Anillo [lon, lat] → "lat,lon lat,lon …" cerrado. */
function poligonoCap(anillo) {
  const pts = anillo.map(([lon, lat]) => `${lat},${lon}`);
  if (pts[0] !== pts[pts.length - 1]) pts.push(pts[0]);
  return pts.join(' ');
}

const EVENTO = {
  inundacion: 'Lluvia sobre el umbral: riesgo de inundación',
  deslizamiento: 'Lluvia sobre el umbral: riesgo de deslizamiento',
};

/**
 * @returns {{ xml: string, zonas: number } | null}  null si `zona` no existe.
 */
export function alertaCap(datos, { fechaHora, zona } = {}) {
  const plan = new Map(datos.plan.map((z) => [z.id_zona, z]));
  const idZona = zona ? [...plan.keys()].find((k) => k.toUpperCase() === String(zona).trim().toUpperCase()) : null;
  if (zona && !idZona) return null;
  const alta = new Map();
  for (const f of datos.zonas.features) {
    const p = f.properties;
    if (p.elemento === 'zona' && p.nivel_amenaza === 'alta') alta.set(p.id_zona, f.geometry.coordinates[0]);
  }

  const filas = alertasLluvia(datos, fechaHora);
  const fh = filas[0]?.fecha_hora ?? null;
  // Una zona puede estar cubierta por varias estaciones: se toma la de mayor % del umbral.
  const porZona = new Map();
  for (const r of filas) {
    if (!r.en_alerta || (idZona && r.id_zona !== idZona)) continue;
    if (!porZona.has(r.id_zona) || porZona.get(r.id_zona).pct_umbral < r.pct_umbral) porZona.set(r.id_zona, r);
  }

  const infos = [...porZona.values()].sort((a, b) => b.pct_umbral - a.pct_umbral).map((r) => {
    const z = plan.get(r.id_zona);
    const anillo = alta.get(r.id_zona);
    const accion = z?.alerta_temprana?.accion ?? 'Activar vigilancia en la zona y comunicar la alerta a las familias.';
    return `  <info>
    <language>es-CO</language>
    <category>Met</category>
    <event>${esc(EVENTO[r.tipo_amenaza] ?? 'Lluvia sobre el umbral')}</event>
    <urgency>Expected</urgency>
    <severity>${r.pct_umbral >= 150 ? 'Severe' : 'Moderate'}</severity>
    <certainty>Likely</certainty>
    <effective>${fechaLocal(r.fecha_hora)}</effective>
    <senderName>Territorio Previene (simulación con datos sintéticos)</senderName>
    <headline>${esc(`${r.nombre_zona}: lluvia de ${fmt(r.lluvia_mm_h)} mm/h, ${r.pct_umbral} % del umbral`)}</headline>
    <description>${esc(`${/^estaci/i.test(r.nombre_estacion ?? "") ? "La" : "La estación"} ${r.nombre_estacion} (${r.estacion}) registró ${fmt(r.lluvia_mm_h)} mm/h el ${r.fecha_hora}, frente a un umbral de ${fmt(r.umbral)} mm/h para la zona ${r.id_zona} (${r.pct_umbral} % del umbral). Alerta temprana por umbral de lluvia: Decreto 1807 de 2014, art. 20.`)}</description>
    <instruction>${esc(accion)}</instruction>
    <area>
      <areaDesc>${esc(`${r.nombre_zona} (${r.id_zona}), amenaza alta${z?.localidad ? `, ${z.localidad}` : ''}`)}</areaDesc>${anillo ? `
      <polygon>${poligonoCap(anillo)}</polygon>` : ''}
    </area>
  </info>`;
  });

  const id = `territorio-previene-lluvia-${(fh ?? 'sin-fecha').replace(/[^0-9]/g, '')}-${idZona ?? 'todas'}`;
  const note = infos.length ? '' : `
  <note>${esc(`Ninguna zona${idZona ? ` (${idZona})` : ''} supera su umbral de lluvia${fh ? ` el ${fh}` : ''}. Mensaje sin bloques info.`)}</note>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
  <identifier>${esc(id)}</identifier>
  <sender>${CAP_SENDER}</sender>
  <sent>${isoColombia()}</sent>
  <status>Exercise</status>
  <msgType>Alert</msgType>
  <scope>Public</scope>${note}
${infos.join('\n')}${infos.length ? '\n' : ''}</alert>
`;
  return { xml, zonas: infos.length };
}
