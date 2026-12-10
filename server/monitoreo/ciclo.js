// Ciclo de monitoreo: lo que AlertMe hace solo, de punta a punta, cada MONITOREO_MIN minutos (15 por defecto) y al arrancar.
//
//   1. Analizar   → los datos del reto ya limpios y validados (inmuebles, hogares, zonas, eventos).
//   2. Medir      → métricas de riesgo (modelo R = A × V × E) y exposición de las zonas.
//   3. Alertar    → lluvia de la hora (Open-Meteo, o los datos de muestra en la fecha de la demo) contra el umbral de cada zona.
//   4. Avisar     → por cada zona que llega al umbral, el aviso a hogares con la plantilla local:
//                   · modo prueba: sale solo, y solo a NOTIF_NUMEROS_PRUEBA (SMS, WhatsApp, llamada según lo configurado);
//                   · modo real: queda para que una persona de Prevención lo apruebe (nunca sale solo).
//
// El ciclo no repite el aviso de una zona para la misma hora de lluvia (clave zona + hora). MONITOREO=off lo apaga.
import { alertaTelegram } from '../canales/telegram.js';
import { alertaCorreo } from '../canales/correo.js';
import { enviarPush } from '../notificaciones/push.js';
import { alertasLluviaReal } from '../clima/openmeteo.js';
import { alertasLluvia } from '../api/alertas.js';
import { fechaDemo } from '../integraciones/index.js';
import { aceptaNotificaciones } from '../api/privacidad.js';
import { avisoAutomatico } from '../api/notificaciones.js';
import { bitacoraCompartida } from '../notificaciones/almacen.js';
import { configurarNotificaciones, estadoMensajeria } from '../notificaciones/proveedores.js';

const ORDEN_NIVEL = ['critico', 'alto', 'medio', 'bajo'];
const estado = new WeakMap(); // datos → { ultimo, timer, corriendo, intervalo_min }

const suma = (xs, f) => xs.reduce((a, x) => a + (Number(f(x)) || 0), 0);
const maxZonasPorCiclo = (env) => {
  const n = Number(env.MONITOREO_MAX_ZONAS);
  return Number.isSafeInteger(n) && n > 0 ? n : 3;
};

function analisis(datos) {
  const porTipo = {};
  for (const z of datos.plan) porTipo[z.tipo_amenaza] = (porTipo[z.tipo_amenaza] ?? 0) + 1;
  return {
    inmuebles: datos.inmuebles.length,
    hogares: datos.hogares.length,
    personas: suma(datos.inmuebles, (x) => x.num_personas),
    zonas: datos.plan.length, zonas_por_amenaza: porTipo,
    eventos_historicos: datos.eventos?.length ?? 0,
    lecturas_lluvia: datos.lluvia?.length ?? 0,
    modelo: datos.modelo?.version ?? null,
    hallazgos_calidad: datos.calidad?.hallazgos ?? null, corregidos_calidad: datos.calidad?.corregidos ?? null,
  };
}

function metricas(datos) {
  const ind = datos.indicadores ?? {};
  const porNivel = Object.fromEntries(ORDEN_NIVEL.map((n) => [n, ind.por_nivel?.[n]?.inmuebles ?? datos.inmuebles.filter((x) => x.nivel === n).length]));
  return {
    por_nivel: porNivel,
    personas_criticas: ind.meta?.personas_criticas_antes ?? null,
    criticos_despues_del_plan: ind.meta?.criticos_despues ?? null,
    reduccion_criticos_pct: ind.meta?.reduccion_criticos_pct ?? null,
    vulnerables_en_critico: ind.criticos_vulnerables ?? null,
    hogares_con_consentimiento: datos.hogares.filter(aceptaNotificaciones).length,
  };
}

async function alertas(datos) {
  try {
    return await alertasLluviaReal(datos);
  } catch {
    // Sin ninguna fuente de clima: el histórico del reto en la fecha de la demo.
    return alertasLluvia(datos, fechaDemo(datos));
  }
}

/** Nivel más alto con hogares que aceptan avisos en la zona (el aviso del ciclo va a ese grupo). */
function nivelAviso(datos, id_zona) {
  const hogaresPor = new Map();
  for (const h of datos.hogares) if (aceptaNotificaciones(h)) hogaresPor.set(h.id_inmueble, (hogaresPor.get(h.id_inmueble) ?? 0) + 1);
  for (const n of ORDEN_NIVEL) {
    if (datos.inmuebles.some((x) => x.id_zona === id_zona && x.nivel === n && hogaresPor.has(x.id_inmueble))) return n;
  }
  return null;
}

function exposicionZona(datos, id_zona) {
  const xs = datos.inmuebles.filter((x) => x.id_zona === id_zona);
  const ids = new Set(xs.map((x) => x.id_inmueble));
  const hs = datos.hogares.filter((h) => ids.has(h.id_inmueble));
  return {
    inmuebles: xs.length, personas: suma(xs, (x) => x.num_personas),
    criticos: xs.filter((x) => x.nivel === 'critico').length, altos: xs.filter((x) => x.nivel === 'alto').length,
    hogares: hs.length, hogares_con_consentimiento: hs.filter(aceptaNotificaciones).length,
    menores_5: suma(xs, (x) => x.menores_5), adultos_mayores: suma(xs, (x) => x.adultos_mayores),
    personas_discapacidad: suma(xs, (x) => x.personas_discapacidad),
  };
}

/** Corre el ciclo una vez. `origen`: arranque | reloj | manual. */
export async function correrCiclo(datos, { env = process.env, fetchImpl = globalThis.fetch, db, origen = 'manual', quien = null } = {}) {
  const s = estado.get(datos) ?? {};
  estado.set(datos, s);
  if (s.corriendo) return s.corriendo;
  s.corriendo = (async () => {
    const inicio = Date.now();
    const bitacora = db ?? bitacoraCompartida(env.NOTIF_DB);
    const pasos = [];
    const paso = (id, nombre, resumen, extra = {}) => pasos.push({ id, nombre, resumen, ...extra });

    const a = analisis(datos);
    paso('analizar', 'Analizar los datos', `${a.inmuebles} inmuebles, ${a.hogares} hogares y ${a.zonas} zonas de amenaza; ${a.eventos_historicos} emergencias históricas y ${a.lecturas_lluvia} lecturas de lluvia.`, { datos: a });

    const m = metricas(datos);
    paso('medir', 'Generar métricas', `${m.por_nivel.critico} inmuebles en riesgo crítico y ${m.por_nivel.alto} en alto${m.personas_criticas != null ? ` (${m.personas_criticas} personas en crítico)` : ''}. Con el plan, los críticos bajan a ${m.criticos_despues_del_plan ?? '—'}.`, { datos: m });

    const filas = await alertas(datos);
    const enAlerta = filas.filter((f) => f.en_alerta);
    const fuente = filas[0]?.etiqueta_fuente ?? 'Sin fuente';
    const hora = filas.find((f) => f.fecha_hora)?.fecha_hora ?? null;
    const zonasAlerta = enAlerta.map((f) => ({
      id_zona: f.id_zona, nombre_zona: f.nombre_zona, tipo_amenaza: f.tipo_amenaza, lluvia_mm_h: f.lluvia_mm_h, umbral: f.umbral,
      pct_umbral: f.pct_umbral, fecha_hora: f.fecha_hora, exposicion: exposicionZona(datos, f.id_zona),
    }));
    paso('alertar', 'Generar alertas', enAlerta.length
      ? `${enAlerta.length} de ${filas.length} zonas llegan al umbral de lluvia (${fuente}${hora ? `, ${hora}` : ''}).`
      : `Ninguna zona llega al umbral de lluvia (${fuente}${hora ? `, ${hora}` : ''}).`, { datos: { fuente, hora, zonas: zonasAlerta } });

    const config = configurarNotificaciones(env);
    const avisos = [];
    const tope = maxZonasPorCiclo(env);
    for (const [i, z] of zonasAlerta.entries()) {
      const zona = datos.plan.find((p) => p.id_zona === z.id_zona);
      const nivel = zona && nivelAviso(datos, z.id_zona);
      if (!zona || !nivel) { avisos.push({ id_zona: z.id_zona, nombre_zona: z.nombre_zona, estado: 'sin_destinatarios', motivo: 'Ningún hogar de la zona aceptó recibir avisos.' }); continue; }
      if (i >= tope) { avisos.push({ id_zona: z.id_zona, nombre_zona: z.nombre_zona, nivel, estado: 'requiere_aprobacion', motivo: `El ciclo envía solo las ${tope} zonas más urgentes (MONITOREO_MAX_ZONAS); prepare esta en Avisos.` }); continue; }
      const clave = `${z.id_zona}|${z.fecha_hora ?? 'sin-hora'}`;
      try {
        const r = await avisoAutomatico(datos, zona, nivel, {
          env, fetchImpl, db: bitacora, clave,
          motivo: `Lluvia ${z.lluvia_mm_h ?? '—'} mm/h ≥ umbral ${z.umbral ?? '—'} mm/h (${z.fecha_hora ?? 'hora actual'})`,
        });
        // Telegram: la misma alerta (texto de WhatsApp) a los chats de prueba, una sola vez por aviso nuevo.
        const textoTg = r.ficha?.vista_previa?.find((v) => v.canal === 'whatsapp')?.mensaje;
        const telegram = r.ficha && textoTg ? await alertaTelegram(textoTg, { env, fetchImpl }) : 0;
        const correo = r.ficha && textoTg
          ? await alertaCorreo({ titulo: `Alerta de lluvia en ${z.nombre_zona}`, texto: textoTg, nivel, zona: z.nombre_zona, url: env.NOTIF_ENLACE_APP }, { env, fetchImpl })
          : 0;
        const resultados = r.ficha?.resultados ?? [];
        avisos.push({
          id_zona: z.id_zona, nombre_zona: z.nombre_zona, nivel, estado: r.estado, motivo: r.motivo ?? null, faltantes: r.faltantes,
          id_aviso: r.ficha?.id ?? null,
          enviados: resultados.filter((x) => ['en_cola', 'enviado', 'entregado', 'aceptado', 'completado'].includes(x.estado)).length + telegram + correo,
          telegram, correo,
          resultados: resultados.map(({ canal, telefono, estado: e, motivo, proveedor, servicio }) => ({ canal, telefono, estado: e, motivo: motivo ?? null, proveedor: proveedor ?? null, servicio: servicio ?? null })),
          mensaje: r.ficha?.vista_previa?.find((v) => v.canal === 'sms')?.mensaje ?? null,
        });
      } catch (e) {
        avisos.push({ id_zona: z.id_zona, nombre_zona: z.nombre_zona, nivel, estado: 'error', motivo: e.message });
      }
    }
    // Push a los dispositivos del equipo: alerta nueva (prueba) o aviso por aprobar (real). Una vez por zona y hora.
    for (const x of avisos.filter((a) => a.id_aviso || (config.modo === 'real' && a.estado === 'requiere_aprobacion'))) {
      const clavePush = `push|${x.id_zona}|${zonasAlerta.find((z) => z.id_zona === x.id_zona)?.fecha_hora ?? ''}`;
      if (bitacora.ajuste?.(clavePush)) continue;
      bitacora.guardarAjuste?.(clavePush, '1');
      enviarPush(bitacora, {
        titulo: x.id_aviso ? `Alerta de lluvia: ${x.nombre_zona}` : `Aviso por aprobar: ${x.nombre_zona}`,
        cuerpo: x.id_aviso ? `Nivel ${x.nivel}. Se avisó a ${x.enviados} contacto(s) de prueba.` : 'La lluvia llega al umbral. Revise y apruebe el aviso en AlertMe.',
        url: '/app/', etiqueta: `ciclo-${x.id_zona}`,
      }, { env, filtro: (s) => s.ambito === 'funcionario' }).catch((e) => console.error('[push]', e.message));
    }
    const enviados = suma(avisos, (x) => x.enviados);
    const nuevos = avisos.filter((x) => x.id_aviso).length;
    paso('avisar', 'Notificar', !zonasAlerta.length ? 'Sin zonas en alerta: no hay nada que avisar.'
      : config.modo === 'real' ? 'Modo real: los avisos esperan la aprobación de Prevención.'
        : !nuevos && avisos.some((x) => x.estado === 'sin_configurar') ? `No salió ningún aviso: ${avisos.find((x) => x.estado === 'sin_configurar').motivo}.`
        : `${nuevos} aviso${nuevos === 1 ? '' : 's'} de prueba nuevo${nuevos === 1 ? '' : 's'}, ${enviados} mensaje${enviados === 1 ? '' : 's'} aceptado${enviados === 1 ? '' : 's'} por los proveedores (solo a los números de prueba)${avisos.some((x) => x.estado === 'ya_avisado') ? '; las zonas ya avisadas para esta hora no se repiten' : ''}.`,
    { datos: { modo: config.modo, numeros_prueba: config.numeros.size, avisos } });

    const resultado = {
      corrido_en: new Date(inicio).toISOString(), ms: Date.now() - inicio, origen, por: quien,
      modo: config.modo, mensajeria: estadoMensajeria(env), pasos,
    };
    s.ultimo = resultado;
    return resultado;
  })().finally(() => { s.corriendo = null; });
  return s.corriendo;
}

export function ultimoCiclo(datos) {
  const s = estado.get(datos);
  return { activo: Boolean(s?.timer), intervalo_min: s?.intervalo_min ?? null, ultimo: s?.ultimo ?? null };
}

/** Arranca el ciclo automático (server/index.js). MONITOREO=off lo apaga. */
export function iniciarMonitoreo(datos, env = process.env) {
  const s = estado.get(datos) ?? {};
  estado.set(datos, s);
  if (String(env.MONITOREO ?? '').toLowerCase() === 'off' || s.timer) return;
  const min = Number(env.MONITOREO_MIN) > 0 ? Number(env.MONITOREO_MIN) : 15;
  s.intervalo_min = min;
  const correr = (origen) => correrCiclo(datos, { env, origen }).then((r) => {
    const avisar = r.pasos.find((p) => p.id === 'avisar');
    console.log(`[monitoreo] ${r.pasos.find((p) => p.id === 'alertar').resumen} ${avisar.resumen}`);
  }).catch((e) => console.error('[monitoreo]', e.message));
  s.timer = setInterval(() => correr('reloj'), min * 60_000);
  s.timer.unref?.();
  setTimeout(() => correr('arranque'), 8_000).unref?.();
  console.log(`[monitoreo] ciclo analizar → medir → alertar → avisar cada ${min} min`);
}
