// Trámites por chat (WhatsApp, SMS, Telegram): reportar un caso y suscribirse a alertas conversando.
// Son pasos fijos (no IA): el reporte sale igual que el de la web (anónimo, radicado, misma validación) y la
// suscripción pide el sí explícito de la Ley 1581 antes de guardar el número.
// El estado de cada conversación vive en RAM unos minutos, por número; el reporte NUNCA guarda el número.
import { normalizarTexto } from '../api/privacidad.js';
import { guardarReporte, leerReportes, TIPOS_REPORTE, validarReporte } from '../api/reportes.js';
import { inscribirAlertas } from '../api/publico.js';
import { barrioDelTexto } from './agente-ciudadano.js';
import { leerMetadatos } from '../fotos/metadatos.js';
import { guardarFoto, iniciarAnalisis } from '../fotos/almacen.js';
import { huellaFoto, verificarReporte } from '../api/verificacion-reportes.js';

const VIGENCIA_MS = 15 * 60_000;
const estados = new Map(); // telefono -> { tramite, paso, tipo, barrio, descripcion, vence }

const sin = (s) => normalizarTexto(s);
const ORDEN = Object.keys(TIPOS_REPORTE);
const PISTAS = {
  arroyo_tapado: /\b(arroyo|canal|cano|alcantarilla|sumidero)\w*.*\b(tapad|basura|obstru|lleno)|\b(tapad|basura)\w*.*\b(arroyo|canal|cano)/,
  agua_represada: /\b(represad|inund|encharc|empozad|se llena de agua|calle .*agua|creciente)\w*/,
  grieta: /\b(grieta|rajadura|fisura|agriet|cuartead)\w*/,
  ladera: /\b(ladera|derrumb|desliz|desprend|piedra|talud|barranc|loma)\w*/,
  arbol: /\b(arbol|poste|cable)\w*/,
  quema: /\b(quema|fuego|incendi|humo|candela)\w*/,
};
const RE_QUIERO_REPORTAR = /\b(report\w*|denunci\w*|quiero avisar de|hay un problema)\b/;
export const RE_SUSCRIBIR = /\b(suscrib\w*|inscrib\w*|recibir (las )?alertas|quiero (recibir )?(las )?alertas|avisenme|me avisen)\b/;
const RE_CANCELAR = /^(cancelar|cancela|cancelo|olvidalo|dejalo|salir)\b/;
const RE_SI = /^(si|sí|acepto|si acepto|dale|ok|listo|de acuerdo|claro)\b/;
const RE_RADICADO = /\btp-\d{4}-\d{3,6}\b/i;

const negrita = (canal, s) => (canal === 'whatsapp' ? `*${s}*` : s);
const menuTipos = (canal) => ORDEN.map((k, i) => `${i + 1}. ${TIPOS_REPORTE[k]}`).join(canal === 'sms' ? ' ' : '\n');

function tipoDe(t) {
  const n = Number(t.match(/^\s*(\d)\b/)?.[1]);
  if (n >= 1 && n <= ORDEN.length) return ORDEN[n - 1];
  for (const [k, re] of Object.entries(PISTAS)) if (re.test(t)) return k;
  if (/\botr[ao]\b/.test(t)) return 'otro';
  return null;
}

async function barrioDe(datos, texto) {
  const u = await barrioDelTexto(datos, texto);
  if (u?.barrio) return { barrio: u.barrio };
  if (u?.candidatos) return { candidatos: u.candidatos };
  return null;
}

/**
 * Atiende el mensaje si es (o continúa) un trámite. Devuelve { texto, intencion } o null para que siga el agente.
 * `almacen`: bitácora (para inscribir). `ahora` para pruebas.
 */
export async function atenderTramite(datos, { texto, canal, telefono, almacen, barrioInscrito = null, foto = null, ubicacion = null }, { ahora = Date.now() } = {}) {
  const crudo = String(texto ?? '').slice(0, 500).trim();
  const t = sin(crudo);
  const adjunto = !!(foto || ubicacion);
  if (!telefono || (!t && !adjunto)) return null;
  for (const [k, e] of estados) if (e.vence < ahora) estados.delete(k);
  let e = estados.get(telefono);

  // Consulta de un radicado: «estado TP-2026-00012».
  const rad = crudo.match(RE_RADICADO)?.[0];
  if (rad && !e) {
    const g = (await leerReportes()).find((x) => x.radicado.toUpperCase() === rad.toUpperCase());
    return { intencion: 'radicado', texto: g ? `El reporte ${g.radicado} (${g.tipo_texto}, ${g.barrio}) está así: ${g.estado_texto}.` : `No encontramos el radicado ${rad.toUpperCase()}. Revise que esté bien escrito.` };
  }

  if (!e) {
    if (RE_QUIERO_REPORTAR.test(t) || adjunto) e = { tramite: 'reporte' }; // una foto o ubicación suelta abre un reporte
    else if (RE_SUSCRIBIR.test(t) && !/^(tg|web):/.test(String(telefono))) e = { tramite: 'alertas' }; // Telegram y el chat de la página no tienen número
    else return null;
    e.inicio = true;
  } else if (RE_CANCELAR.test(t)) {
    estados.delete(telefono);
    return { intencion: 'tramite_cancelado', texto: 'Listo, lo dejamos así. Si necesita algo más, escríbame. Si hay peligro, llame al 123.' };
  }
  e.vence = ahora + VIGENCIA_MS;
  estados.set(telefono, e);
  const guardar = () => estados.set(telefono, e);

  // Datos que traiga el mensaje (en cualquier paso).
  const b = !e.barrio ? await barrioDe(datos, crudo) : null;
  if (b?.barrio) e.barrio = b.barrio;

  if (e.tramite === 'reporte') {
    if (foto) e.foto = foto;
    if (ubicacion) e.ubicacion = ubicacion;
    if (!e.tipo) e.tipo = tipoDe(t);
    const termina = /^(no|nada|ninguna|listo|ya|enviar|envialo|asi esta bien)\b/.test(t);
    if ((e.inicio && crudo.length > 25) || (adjunto && crudo.length > 3)) e.descripcion = crudo;
    else if (e.paso === 'descripcion' && crudo && !termina) e.descripcion = crudo;
    delete e.inicio;
    if (!e.tipo) { e.paso = 'tipo'; guardar(); return { intencion: 'reporte_tipo', texto: `Vamos a hacer su reporte (es anónimo)${e.foto ? ', ya tengo su foto' : ''}. ¿Qué está pasando? Responda con el número:${canal === 'sms' ? ' ' : '\n'}${menuTipos(canal)}` }; }
    if (!e.barrio) {
      e.paso = 'barrio'; guardar();
      return { intencion: 'reporte_barrio', texto: b?.candidatos ? `Esa vía pasa por varios barrios: ${b.candidatos.join(', ')}. ¿En cuál es?` : `${TIPOS_REPORTE[e.tipo]}. ¿En qué barrio es? También me sirve la dirección aproximada (por ejemplo: Calle 60 con Carrera 28).` };
    }
    // Paso abierto: descripción, foto y ubicación (ayudan a validarlo). Termina con texto o con LISTO/NO.
    if (e.paso !== 'descripcion' || (adjunto && !crudo)) {
      e.paso = 'descripcion'; guardar();
      const falta = [!e.foto && 'una foto', !e.ubicacion && canal === 'whatsapp' && 'su ubicación (📎 › Ubicación)', e.descripcion == null && 'una descripción corta'].filter(Boolean);
      if (falta.length) {
        return { intencion: 'reporte_descripcion', texto: `${adjunto ? 'Recibido. ' : ''}Si puede, envíeme ${falta.join(', ').replace(/, ([^,]*)$/, ' y $1')}: nos ayudan a comprobar el reporte. No incluya nombres ni teléfonos. Cuando termine escriba LISTO.` };
      }
    }
    estados.delete(telefono);
    try {
      const reporte = { ...validarReporte({ barrio: e.barrio, tipo: e.tipo, descripcion: e.descripcion ?? '' }, datos), origen: canal };
      let meta = null, huella = null;
      if (e.foto) {
        meta = leerMetadatos(e.foto);
        huella = huellaFoto(e.foto);
        try {
          const f = await guardarFoto(e.foto, { tipo: 'reporte' });
          iniciarAnalisis(f);
          reporte.fotoId = f.id; reporte.foto_huella = huella;
        } catch (err) { meta = null; reporte.nota_foto = `La foto no se pudo guardar: ${err.message}`; }
      }
      const duplicada = !!huella && (await leerReportes()).some((x) => x.foto_huella === huella);
      reporte.verificacion = verificarReporte(datos, { barrio: e.barrio, meta, ubicacion: e.ubicacion ?? null, duplicada, ahora });
      const g = await guardarReporte(reporte);
      return { intencion: 'reporte_creado', texto: `${negrita(canal, 'Reporte recibido.')} Radicado ${negrita(canal, g.radicado)}: ${g.tipo_texto} en ${g.barrio}${e.foto ? ', con foto' : ''}. El equipo de Prevención lo revisa. Para saber cómo va, escríbame «estado ${g.radicado}». Si hay peligro, llame al 123.` };
    } catch (err) { return { intencion: 'reporte_error', texto: `No pude guardar el reporte: ${err.message}` }; }
  }

  // Suscripción a alertas.
  delete e.inicio;
  if (!e.barrio && barrioInscrito && e.paso !== 'barrio') e.barrio = barrioInscrito;
  if (!e.barrio) {
    e.paso = 'barrio'; guardar();
    return { intencion: 'alertas_barrio', texto: b?.candidatos ? `Esa vía pasa por varios barrios: ${b.candidatos.join(', ')}. ¿Cuál es el suyo?` : '¿De qué barrio quiere recibir las alertas? También me sirve su dirección aproximada.' };
  }
  if (e.paso !== 'consentimiento') {
    e.paso = 'consentimiento'; guardar();
    return { intencion: 'alertas_consentimiento', texto: `Para avisarle por este medio si hay alerta en ${negrita(canal, e.barrio)}, necesito su autorización: usaremos su número ${negrita(canal, 'solo')} para alertas de riesgo de ese barrio (Ley 1581 de 2012). Puede darse de baja cuando quiera escribiendo BAJA. ¿Acepta? Responda SI o NO.` };
  }
  if (!RE_SI.test(t)) {
    estados.delete(telefono);
    return { intencion: 'alertas_rechazo', texto: 'Entendido, no guardamos su número. Si cambia de opinión, escríbame «quiero alertas».' };
  }
  estados.delete(telefono);
  const canalAviso = canal === 'sms' || canal === 'chat' ? 'sms' : 'whatsapp';
  try {
    inscribirAlertas(datos, { barrio: e.barrio, canal: canalAviso, consentimiento: true, telefono: String(telefono).replace(/^\+57/, '') }, almacen);
    return { intencion: 'alertas_inscrito', texto: `Listo: le avisaremos por aquí si hay alerta de lluvia en ${negrita(canal, e.barrio)}. Escriba BAJA cuando no quiera recibir más.` };
  } catch (err) { return { intencion: 'alertas_error', texto: `No pude inscribirlo: ${err.message}` }; }
}

export const _estadosTramites = estados; // pruebas
