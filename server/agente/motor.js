// Motor de los flujos del agente: evalúa con el clima real y los datos del territorio, arma los borradores,
// espera la aprobación humana y envía por la mensajería real. Nada se inventa: si falta un servicio o una
// credencial, el resultado lo dice («Falta configurar …») y no se finge un envío.
//
//   vistaPreviaFlujo(flujo)            → qué pasaría ahora mismo. NO envía ni guarda.
//   ejecutarFlujo(id, { origen, quien }) → crea una ejecución; si el flujo tiene aprobación, queda esperando.
//   aprobarEjecucion(id, quien) / cancelarEjecucion(id, quien)
//   iniciarMotor(datos)                → revisa el clima cada AGENTE_INTERVALO_MIN (15) y las horas fijas.
// Las ejecuciones se guardan en data/agente/ejecuciones.json (AGENTE_EJECUCIONES), sin teléfonos.
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PASOS, ORDENES, ROLES_INTERNOS, CANALES_FLUJO, DISPARADORES } from './catalogo.js';
import { obtenerFlujo, listarFlujos, ajustesAgente, variablesZona, rellenar, vistaPrevia } from './flujos.js';
import { leerClima, estadoCanales, enviarMensaje, telefonoHogar, telefonosEquipo, VARIABLE_TELEFONOS } from './conectores.js';
import { aceptaNotificaciones } from '../api/privacidad.js';
import { mapearCanal } from '../notificaciones/canales.js';
import { motivosPendiente } from '../api/visitas.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const archivo = () => process.env.AGENTE_EJECUCIONES
  || (process.env.AGENTE_ARCHIVO ? path.join(path.dirname(process.env.AGENTE_ARCHIVO), 'ejecuciones.json') : path.join(ROOT, 'data/agente/ejecuciones.json'));
const MAX_EJECUCIONES = 300;
const VIGENCIA_MS = 2 * 60 * 60_000;      // un borrador sin aprobar vence en 2 horas: la lluvia cambia
const REPETIR_MS = 6 * 60 * 60_000;       // el motor no repite el mismo aviso (mismas zonas) antes de 6 horas
const tope = () => { const n = Number(process.env.AGENTE_TOPE_ENVIO); return Number.isSafeInteger(n) && n > 0 ? n : 50; };
const dec = (v) => (v === null || v === undefined ? '—' : String(Math.round(v * 10) / 10).replace('.', ','));
const vuln = (o) => (Number(o.menores_5) || 0) + (Number(o.adultos_mayores) || 0) + (Number(o.personas_discapacidad) || 0);

// ------------------------------------------------------------------ evaluación (común a vista previa y ejecución)
/**
 * Evalúa el flujo con el clima real del momento. Devuelve todo lo necesario para mostrar o enviar.
 * `destinos` lleva ids de hogares, nunca teléfonos.
 */
export async function evaluarFlujo(flujo, datos) {
  const ajustes = await ajustesAgente();
  const hogaresFlujo = flujo.tipo === 'aviso_hogares';
  const existe = (t) => flujo.pasos.some((p) => p.tipo === t);
  const activo = (t) => flujo.pasos.some((p) => p.tipo === t && p.activo);
  const cfg = (t) => flujo.pasos.find((p) => p.tipo === t)?.config ?? {};
  const { niveles, amenazas, umbral, probabilidad_min_pct } = flujo.condiciones;
  const problemas = [];
  const traza = [];
  const anotar = (tipo, texto) => traza.push({ tipo, nombre: PASOS[tipo].nombre, activo: activo(tipo), resultado: activo(tipo) ? texto : 'Paso desactivado: se salta.' });

  // Clima real (solo si el flujo depende de la lluvia)
  const usaLluvia = umbral.modo !== 'ninguno';
  const observada = flujo.disparador.tipo === 'lluvia_observada';
  const clima = usaLluvia ? await leerClima(datos) : null;
  if (clima && !clima.ok) problemas.push(clima.problema);
  const escenario = {
    disparador: DISPARADORES[flujo.disparador.tipo].nombre,
    clima: clima?.ok ? { fuente: clima.fuente, actualizado_en: clima.actualizado_en, desactualizado: clima.desactualizado } : null,
    nota: !usaLluvia
      ? 'Este flujo no depende de la lluvia: usa los datos del territorio tal como están ahora.'
      : !clima.ok ? 'No hay datos de clima: no se puede saber qué zonas llegan al umbral.'
        : `${observada ? 'Lluvia de la hora actual' : 'Máximo de lluvia por hora en las próximas 24 horas'} según ${clima.fuente === 'open-meteo' ? 'Open-Meteo' : clima.fuente}, actualizado ${new Date(clima.actualizado_en).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' })}${clima.desactualizado ? ' (sin conexión: es la última descarga guardada)' : ''}.`,
  };

  // 1. Calcular el riesgo (modelo vigente)
  const conNivel = datos.inmuebles.filter((x) => niveles.includes(x.nivel) && amenazas.includes(x.tipo_amenaza));
  if (existe('calcular_riesgo')) anotar('calcular_riesgo', `Modelo ${datos.modelo.version}: ${datos.inmuebles.length} viviendas con puntaje; ${conNivel.length} en los niveles y amenazas elegidos.`);

  // 2. Elegir las zonas
  const umbralDe = (z) => {
    const delPlan = z.umbral_lluvia_mm_h === null || z.umbral_lluvia_mm_h === '' || z.umbral_lluvia_mm_h === undefined ? null : Number(z.umbral_lluvia_mm_h);
    return umbral.modo === 'global' ? (delPlan === null ? null : umbral.global_mm_h) : umbral.modo === 'por_zona' ? (umbral.por_zona[z.id_zona] ?? delPlan) : null;
  };
  let zonas = datos.plan.filter((z) => amenazas.includes(z.tipo_amenaza)).map((z) => {
    const u = umbralDe(z);
    if (!usaLluvia) return { id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, lluvia_mm_h: null, probabilidad_pct: null, hora_pico: null, umbral_mm_h: null, pct_umbral: null, dispara: true };
    const c = clima.ok ? clima.zonas.get(z.id_zona) : null;
    const mm = c ? (observada ? c.lluvia_actual_mm_h : c.max_24h_mm_h) : null;
    const prob = c?.probabilidad_max_pct ?? null;
    const probOk = observada || probabilidad_min_pct == null || (prob != null && prob >= probabilidad_min_pct);
    return {
      id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, lluvia_mm_h: mm, probabilidad_pct: observada ? null : prob,
      hora_pico: observada ? null : c?.hora_pico ?? null, umbral_mm_h: u, pct_umbral: u && mm != null ? Math.round((100 * mm) / u) : null,
      dispara: u != null && mm != null && mm >= u && probOk,
    };
  });
  if (existe('filtrar_zonas') && !activo('filtrar_zonas') && (!usaLluvia || clima.ok)) zonas = zonas.map((z) => ({ ...z, dispara: true }));
  zonas.sort((a, b) => Number(b.dispara) - Number(a.dispara) || (b.pct_umbral ?? -1) - (a.pct_umbral ?? -1));
  const disparadas = zonas.filter((z) => z.dispara);
  const idsDisp = new Set(disparadas.map((z) => z.id_zona));
  if (existe('filtrar_zonas')) {
    anotar('filtrar_zonas', !usaLluvia ? `${disparadas.length} zonas con las amenazas elegidas.`
      : !clima.ok ? `Sin datos de clima: ${clima.problema}`
        : `${disparadas.length} de ${zonas.length} zonas llegan al umbral${disparadas.length ? `: ${disparadas.slice(0, 5).map((z) => `${z.nombre_zona} (${dec(z.lluvia_mm_h)} de ${dec(z.umbral_mm_h)} mm/h)`).join('; ')}${disparadas.length > 5 ? '…' : ''}` : ''}${probabilidad_min_pct != null && !observada ? `, con probabilidad de al menos ${probabilidad_min_pct} %` : ''}.`);
  }

  // 3. Priorizar viviendas
  let viviendas = conNivel.filter((x) => idsDisp.has(x.id_zona));
  let prioridad = [];
  if (existe('priorizar_viviendas')) {
    const c = cfg('priorizar_viviendas');
    if (c.motivos?.length) {
      viviendas = viviendas.filter((x) => {
        const m = motivosPendiente(x);
        return (c.motivos.includes('sin_visita') && m.includes('Sin visita técnica')) || (c.motivos.includes('construccion_2026') && m.some((t) => t.startsWith('Construcción')));
      });
    }
    if (activo('priorizar_viviendas')) {
      viviendas = [...viviendas].sort(c.orden === 'vulnerables_primero' ? (a, b) => vuln(b) - vuln(a) || b.puntaje - a.puntaje : (a, b) => b.puntaje - a.puntaje);
      prioridad = viviendas.slice(0, ajustes.max_viviendas).map((x) => ({ id_inmueble: x.id_inmueble, barrio: x.barrio, id_zona: x.id_zona, nivel: x.nivel, puntaje: x.puntaje, personas_vulnerables: vuln(x), motivos: motivosPendiente(x) }));
    }
    anotar('priorizar_viviendas', `${viviendas.length} viviendas en la lista, ordenadas por «${ORDENES[c.orden].toLowerCase()}». Se muestran las primeras ${Math.min(viviendas.length, ajustes.max_viviendas)} (máximo de los ajustes).`);
  }

  // Canales: ¿están listos de verdad?
  const canales = await estadoCanales(flujo.canales);
  for (const [k, e] of Object.entries(canales)) if (!e.listo) problemas.push(e.problema);

  // Destinos
  const destinos = [];
  let hogares = null;
  const inmueble = new Map(datos.inmuebles.map((x) => [x.id_inmueble, x]));
  if (hogaresFlujo) {
    const orden = new Map(viviendas.map((x, i) => [x.id_inmueble, i]));
    const hs = datos.hogares.filter((h) => orden.has(h.id_inmueble)).sort((a, b) => orden.get(a.id_inmueble) - orden.get(b.id_inmueble));
    const con = hs.filter(aceptaNotificaciones);
    const por_canal = Object.fromEntries(flujo.canales.map((k) => [k, 0]));
    let fuera = 0, sinCanal = 0, sinTelefono = 0, motivoTel = null;
    for (const h of con) {
      const k = mapearCanal(h.canal_contacto_preferido);
      if (!k) { sinCanal++; continue; }
      if (!(k in por_canal)) { fuera++; continue; }
      por_canal[k]++;
      const t = telefonoHogar(datos, h);
      if (!t.telefono) { sinTelefono++; motivoTel ??= t.motivo; }
      destinos.push({ tipo: 'hogar', id: h.id_hogar, id_inmueble: h.id_inmueble, id_zona: inmueble.get(h.id_inmueble)?.id_zona, canal: k, con_telefono: !!t.telefono });
    }
    if (sinTelefono) problemas.push(motivoTel);
    hogares = {
      en_zonas: hs.length, con_consentimiento: con.length, por_canal, sin_consentimiento: hs.length - con.length,
      sin_canal_digital: sinCanal, canal_fuera_del_flujo: fuera, sin_telefono_verificado: sinTelefono,
      con_personas_vulnerables: con.filter((h) => vuln(h) > 0).length,
      recibirian: destinos.filter((d) => d.con_telefono && canales[d.canal]?.listo).length,
    };
  } else if (disparadas.length) {
    for (const r of flujo.destinatarios.internos) {
      for (const k of flujo.canales) {
        if (k === 'app_interna') { destinos.push({ tipo: 'equipo', id: r, canal: k, con_telefono: true }); continue; }
        const tels = telefonosEquipo(r);
        if (!tels.length) problemas.push(`Falta configurar los teléfonos de ${ROLES_INTERNOS[r].toLowerCase()} (${VARIABLE_TELEFONOS[r]}).`);
        tels.forEach((_, i) => destinos.push({ tipo: 'equipo', id: `${r}:${i}`, rol: r, canal: k, con_telefono: true }));
      }
    }
  }

  // 4. Redactar: un mensaje por zona (y por nivel de vivienda en los avisos a hogares)
  const porVivienda = !hogaresFlujo && !existe('priorizar_viviendas');
  const v0 = porVivienda || (!hogaresFlujo && prioridad.length)
    ? (prioridad[0] ? inmueble.get(prioridad[0].id_inmueble) : [...conNivel].sort((a, b) => b.puntaje - a.puntaje)[0]) : null;
  const zonaPorId = new Map(datos.plan.map((z) => [z.id_zona, z]));
  const varsDe = (id_zona, vivienda) => {
    const z1 = zonas.find((z) => z.id_zona === id_zona);
    return variablesZona(datos, zonaPorId.get(id_zona), {
      hogares: hogaresFlujo, lluvia: z1?.lluvia_mm_h ?? null, umbral: z1?.umbral_mm_h ?? null, niveles, vivienda,
      viviendas: cfg('priorizar_viviendas').motivos?.length ? viviendas.filter((x) => x.id_zona === id_zona).length : undefined,
    });
  };
  const zonaMsg = disparadas[0]?.id_zona ?? (porVivienda ? v0?.id_zona : null);
  let mensajes = [];
  if (existe('redactar')) {
    if (zonaMsg) {
      mensajes = flujo.canales.filter((k) => flujo.plantillas[k]).map((k) => vistaPrevia(k, flujo.plantillas[k], varsDe(zonaMsg, v0)));
      anotar('redactar', `${cfg('redactar').usar_ia ? 'El modelo local redacta el texto con estas cifras; si tarda, se usa la plantilla. ' : ''}Ejemplo con los datos de ${zonaPorId.get(zonaMsg).nombre_zona}${v0 && porVivienda ? ` y la vivienda ${v0.id_inmueble}` : ''}${disparadas.length > 1 ? `; cada una de las ${disparadas.length} zonas recibe su propio texto` : ''}.`);
    } else anotar('redactar', usaLluvia && !clima.ok ? 'No hay nada que redactar sin datos de clima.' : 'No hay nada que redactar: ninguna zona cumple las condiciones ahora.');
  }
  // Texto de cada destino (se arma al enviar; aquí solo se guarda la zona y la vivienda)
  const textoPara = (d) => {
    const viv = d.id_inmueble ? inmueble.get(d.id_inmueble) : v0;
    const zona = d.id_zona ?? zonaMsg;
    return vistaPrevia(d.canal, flujo.plantillas[d.canal], varsDe(zona, viv)).texto;
  };

  const requiere_aprobacion = activo('aprobacion');
  if (existe('aprobacion')) anotar('aprobacion', 'El borrador queda esperando hasta que una persona de Prevención lo apruebe en la bandeja del agente.');
  if (existe('enviar')) {
    const listos = flujo.canales.filter((k) => canales[k].listo).map((k) => CANALES_FLUJO[k].nombre);
    const no = flujo.canales.filter((k) => !canales[k].listo).map((k) => CANALES_FLUJO[k].nombre);
    anotar('enviar', hogaresFlujo
      ? `${hogares.recibirian} de ${destinos.length} hogares se podrían enviar ahora${no.length ? `; sin configurar: ${no.join(', ')}` : ''}${hogares.sin_telefono_verificado ? `; ${hogares.sin_telefono_verificado} sin teléfono verificado` : ''}.`
      : `${flujo.destinatarios.internos.map((r) => ROLES_INTERNOS[r]).join(' y ')} por ${listos.join(', ') || 'ningún canal listo'}${no.length ? `; sin configurar: ${no.join(', ')}` : ''}.`);
  }

  return {
    flujo: { id: flujo.id, nombre: flujo.nombre, version: flujo.version ?? null, activo: flujo.activo, tipo: flujo.tipo },
    listo: !problemas.length, problemas: [...new Set(problemas)], escenario, canales,
    zonas, zonas_disparadas: disparadas.length, viviendas: viviendas.length, prioridad, hogares,
    destinatarios_internos: flujo.destinatarios.internos.map((r) => ({ id: r, nombre: ROLES_INTERNOS[r] })),
    mensajes, requiere_aprobacion, pasos: traza,
    _destinos: destinos, _texto: textoPara,
  };
}

/** Qué pasaría ahora mismo con el clima real y los datos del territorio. No envía ni guarda nada. */
export async function vistaPreviaFlujo(flujo, datos) {
  const { _destinos, _texto, ...r } = await evaluarFlujo(flujo, datos); // eslint-disable-line no-unused-vars
  return {
    ...r, vista_previa: true, enviado: false,
    nota: `Vista previa: no se envió ningún mensaje ni se guardó nada.${flujo.tipo === 'aviso_hogares' ? ' Los mensajes individuales solo van a hogares que aceptaron notificaciones (Ley 1581 de 2012); a los demás se les avisa con la alerta general de la zona o por visita.' : ''}`,
  };
}

// ------------------------------------------------------------------ ejecuciones (almacén)
let ejecuciones = null;
let cola = Promise.resolve();
async function cargar() {
  if (ejecuciones) return ejecuciones;
  try { const j = JSON.parse(await fs.readFile(archivo(), 'utf8')); ejecuciones = Array.isArray(j) ? j : []; }
  catch (e) { if (e.code !== 'ENOENT') throw e; ejecuciones = []; }
  return ejecuciones;
}
function guardar() {
  const snap = JSON.stringify(ejecuciones.slice(-MAX_EJECUCIONES), null, 1);
  cola = cola.then(async () => {
    const f = archivo();
    await fs.mkdir(path.dirname(f), { recursive: true });
    const tmp = `${f}.${process.pid}.tmp`;
    await fs.writeFile(tmp, snap);
    await fs.rename(tmp, f);
  });
  return cola;
}
export function _reiniciarEjecuciones() { ejecuciones = null; }

const publica = (e, ahora = Date.now()) => (e.estado === 'esperando_aprobacion' && Date.parse(e.vence_en) <= ahora ? { ...e, estado: 'vencida' } : e);

export async function listarEjecuciones({ id, limite = 50 } = {}) {
  const es = await cargar();
  return es.filter((e) => !id || e.flujo.id === id).slice(-limite).reverse().map((e) => publica(e));
}

// ------------------------------------------------------------------ ejecutar, aprobar, cancelar
async function enviarDestinos(ej, destinos, texto) {
  const canales = await estadoCanales([...new Set(destinos.map((d) => d.canal))]);
  const resultados = [];
  let intentos = 0;
  for (const d of destinos) {
    const base = { tipo: d.tipo, canal: d.canal, ...(d.tipo === 'hogar' ? { id_hogar: d.id, id_zona: d.id_zona } : { destino: d.rol ? ROLES_INTERNOS[d.rol] : ROLES_INTERNOS[d.id] }) };
    if (d.canal === 'app_interna') { resultados.push({ ...base, estado: 'publicado' }); continue; }
    if (!canales[d.canal]?.listo) { resultados.push({ ...base, estado: 'no_enviado', motivo: canales[d.canal]?.problema }); continue; }
    let tel = null, motivo = null;
    if (d.tipo === 'hogar') ({ telefono: tel, motivo } = telefonoHogar(ej._datos, ej._datos.hogares.find((h) => h.id_hogar === d.id) ?? {}));
    else tel = telefonosEquipo(d.rol)[Number(d.id.split(':')[1])] ?? null;
    if (!tel) { resultados.push({ ...base, estado: 'no_enviado', motivo: motivo ?? 'Sin teléfono configurado.' }); continue; }
    if (intentos >= tope()) { resultados.push({ ...base, estado: 'no_enviado', motivo: `Se alcanzó el tope de ${tope()} envíos por aprobación (AGENTE_TOPE_ENVIO).` }); continue; }
    intentos++;
    try {
      const r = await enviarMensaje({ canal: d.canal, destino: tel, mensaje: texto(d) });
      resultados.push({ ...base, estado: r?.estado === 'error' ? 'error' : 'enviado', id_proveedor: r?.id ?? null });
    } catch (e) {
      resultados.push({ ...base, estado: 'error', motivo: e?.message ?? String(e) });
    }
  }
  return resultados;
}

const resumirResultados = (rs) => rs.reduce((a, r) => ({ ...a, [r.estado]: (a[r.estado] || 0) + 1 }), {});

/**
 * Corre el flujo de verdad. Si nada dispara, no crea nada (devuelve { creada: false, motivo }).
 * Con aprobación activa, queda «esperando_aprobacion»; sin aprobación (solo flujos internos), envía ya.
 */
export async function ejecutarFlujo(id, datos, { origen = 'manual', quien = { usuario: 'sistema', rol: 'sistema' }, ahora = Date.now() } = {}) {
  const flujo = await obtenerFlujo(id);
  if (!flujo) return null;
  if (!flujo.activo) return { creada: false, motivo: 'El flujo está apagado.' };
  const r = await evaluarFlujo(flujo, datos);
  if (flujo.condiciones.umbral.modo !== 'ninguno' && !r.escenario.clima) return { creada: false, motivo: r.problemas[0] ?? 'Sin datos de clima.', problemas: r.problemas };
  if (!r.zonas_disparadas) return { creada: false, motivo: 'Ninguna zona cumple las condiciones ahora.' };
  const zonasDisp = r.zonas.filter((z) => z.dispara).map((z) => z.id_zona);
  const es = await cargar();
  if (origen === 'automatico') {
    const reciente = es.findLast((e) => e.flujo.id === id && e.origen === 'automatico' && ahora - Date.parse(e.creado_en) < REPETIR_MS && e.zonas.join() === zonasDisp.join());
    const pendiente = es.find((e) => e.flujo.id === id && publica(e, ahora).estado === 'esperando_aprobacion');
    if (reciente || pendiente) return { creada: false, motivo: 'Ya hay un aviso igual reciente o esperando aprobación.' };
  }
  const ej = {
    id: randomUUID(), flujo: { id: flujo.id, nombre: flujo.nombre, version: flujo.version, tipo: flujo.tipo }, origen,
    creado_en: new Date(ahora).toISOString(), creado_por: quien.usuario,
    vence_en: new Date(ahora + VIGENCIA_MS).toISOString(),
    estado: r.requiere_aprobacion ? 'esperando_aprobacion' : 'enviando',
    zonas: zonasDisp, zonas_detalle: r.zonas.filter((z) => z.dispara), escenario: r.escenario,
    destinatarios: r._destinos.length, hogares: r.hogares, mensajes: r.mensajes, problemas: r.problemas,
    destinos: r._destinos.map(({ con_telefono, ...d }) => d), // eslint-disable-line no-unused-vars
  };
  es.push(ej);
  if (!r.requiere_aprobacion) {
    const resultados = await enviarDestinos({ _datos: datos }, ej.destinos, r._texto);
    Object.assign(ej, { estado: 'finalizada', enviado_en: new Date().toISOString(), resultados, resumen: resumirResultados(resultados) });
  }
  await guardar();
  return { creada: true, ejecucion: publica(ej) };
}

export async function aprobarEjecucion(idEj, datos, quien) {
  const es = await cargar();
  const ej = es.find((e) => e.id === idEj);
  if (!ej) throw Object.assign(new Error('No existe ese aviso.'), { status: 404 });
  const p = publica(ej);
  if (p.estado === 'vencida') throw Object.assign(new Error('El borrador venció (pasaron más de 2 horas). Vuelva a ejecutar el flujo con el clima de ahora.'), { status: 409 });
  if (ej.estado !== 'esperando_aprobacion') throw Object.assign(new Error(`Este aviso ya está ${ej.estado.replace('_', ' ')}.`), { status: 409 });
  const flujo = await obtenerFlujo(ej.flujo.id);
  if (!flujo) throw Object.assign(new Error('El flujo ya no existe.'), { status: 409 });
  if (flujo.version !== ej.flujo.version) throw Object.assign(new Error(`El flujo cambió (versión ${flujo.version}) desde que se preparó este borrador (versión ${ej.flujo.version}). Descártelo y vuelva a ejecutar el flujo.`), { status: 409 });
  // El texto se arma con la plantilla con la que se creó el borrador (la versión aprobada es la que se vio).
  const r = await evaluarFlujo(flujo, datos);
  ej.estado = 'enviando'; ej.aprobado_por = quien.usuario; ej.aprobado_en = new Date().toISOString();
  await guardar();
  const resultados = await enviarDestinos({ _datos: datos }, ej.destinos, (d) => {
    const m = ej.mensajes.find((x) => x.canal === d.canal);
    return d.tipo === 'hogar' ? r._texto(d) : m?.texto ?? r._texto(d);
  });
  Object.assign(ej, { estado: 'finalizada', enviado_en: new Date().toISOString(), resultados, resumen: resumirResultados(resultados) });
  await guardar();
  return publica(ej);
}

export async function cancelarEjecucion(idEj, quien) {
  const es = await cargar();
  const ej = es.find((e) => e.id === idEj);
  if (!ej) throw Object.assign(new Error('No existe ese aviso.'), { status: 404 });
  if (ej.estado !== 'esperando_aprobacion') throw Object.assign(new Error('Solo se puede descartar un aviso que espera aprobación.'), { status: 409 });
  Object.assign(ej, { estado: 'cancelada', cancelado_por: quien.usuario, cancelado_en: new Date().toISOString() });
  await guardar();
  return publica(ej);
}

// ------------------------------------------------------------------ motor automático
const motor = { activo: false, intervalo_min: null, ultima_revision: null, ultimo_resultado: [], problema: null, timer: null };
const horaBogota = (t = Date.now()) => new Date(t).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hour12: false });
const diaBogota = (t = Date.now()) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const corridasHora = new Map(); // id → día en que ya corrió a su hora

export async function revisarAhora(datos, ahora = Date.now()) {
  const flujos = (await listarFlujos()).filter((f) => f.activo);
  const res = [];
  const tick = Math.round((motor.intervalo_min ?? 15) * 60_000);
  for (const f of flujos) {
    if (f.disparador === 'manual') continue;
    if (f.disparador === 'horario') {
      const completo = await obtenerFlujo(f.id);
      const hora = completo.disparador.hora;
      const [hh, mm] = hora.split(':').map(Number);
      const [ah, am] = horaBogota(ahora).split(':').map(Number);
      const minutos = ah * 60 + am - (hh * 60 + mm);
      if (minutos < 0 || minutos * 60_000 >= tick || corridasHora.get(f.id) === diaBogota(ahora)) continue;
      corridasHora.set(f.id, diaBogota(ahora));
    }
    try { res.push({ id: f.id, ...(await ejecutarFlujo(f.id, datos, { origen: 'automatico', ahora })) }); }
    catch (e) { res.push({ id: f.id, creada: false, motivo: e.message }); }
  }
  motor.ultima_revision = new Date(ahora).toISOString();
  motor.ultimo_resultado = res.map(({ ejecucion, ...x }) => ({ ...x, ...(ejecucion ? { ejecucion: ejecucion.id, estado: ejecucion.estado } : {}) }));
  const sinClima = res.find((x) => x.problemas?.length);
  motor.problema = sinClima ? sinClima.motivo : null;
  return motor.ultimo_resultado;
}

/** Arranca la revisión automática (server/index.js). AGENTE_MOTOR=off la apaga. */
export function iniciarMotor(datos, env = process.env) {
  if (env.AGENTE_MOTOR === 'off' || motor.timer) return;
  const min = Number(env.AGENTE_INTERVALO_MIN) > 0 ? Number(env.AGENTE_INTERVALO_MIN) : 15;
  Object.assign(motor, { activo: true, intervalo_min: min });
  const correr = () => revisarAhora(datos).catch((e) => { motor.problema = e.message; console.error('[agente]', e.message); });
  motor.timer = setInterval(correr, min * 60_000);
  motor.timer.unref?.();
  setTimeout(correr, 5_000).unref?.();
  console.log(`[agente] revisión automática de los flujos cada ${min} min`);
}

export function estadoMotor() {
  const { timer, ...m } = motor; // eslint-disable-line no-unused-vars
  return m;
}
