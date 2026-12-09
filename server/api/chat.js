// POST /api/chat: chat que maneja el mapa. Lo consume `useChat` (@ai-sdk/react) con DefaultChatTransport.
// Responde con el protocolo de stream de mensajes UI del AI SDK (SSE). Formato de las partes: docs/chat.md.
//
// La intención se decide con palabras clave y regex (sin el LLM), sobre el último mensaje del usuario.
// Orden de cada respuesta: start → data-accion → data-tarjeta → data-fuentes → texto (streaming) → finish.
// Privacidad (Ley 1581): el rol `publico` nunca recibe InmuebleRiesgo, hogares ni coordenadas de inmuebles.
import { createUIMessageStream, pipeUIMessageStreamToResponse } from 'ai';
import { leerBody, ErrorHttp } from './http.js';
import { normalizarTexto } from './privacidad.js';
import { alertasLluvia } from './alertas.js';
import { tareas, transmitir } from '../ia/index.js';
import { resumenZonas, resumenIndicadores, tareaPropagacion } from '../ia/tareas-chat.js';
import { explicarCalidad } from '../datos/validacion.js';

const MAX_BODY = 4 * 1024 * 1024; // useChat reenvía todo el historial, con las tarjetas incluidas
const MAX_PREGUNTA = 500;

// ---------------- Lectura del mensaje ----------------

/** Texto del último mensaje del usuario (UIMessage con `parts`; acepta también `content`). */
export function ultimoTextoUsuario(messages) {
  if (!Array.isArray(messages)) return '';
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== 'user') continue;
    if (Array.isArray(m.parts)) return m.parts.filter((p) => p?.type === 'text').map((p) => p.text).join(' ').trim();
    if (typeof m.content === 'string') return m.content.trim();
    return '';
  }
  return '';
}

// ---------------- Geometría ----------------

function bboxDeGeometria(g, b) {
  const recorrer = (c) => {
    if (typeof c[0] === 'number') {
      b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]);
      b[2] = Math.max(b[2], c[0]); b[3] = Math.max(b[3], c[1]);
    } else c.forEach(recorrer);
  };
  if (g?.type === 'GeometryCollection') g.geometries.forEach((x) => bboxDeGeometria(x, b));
  else if (g?.coordinates) recorrer(g.coordinates);
  return b;
}
const VACIO = () => [Infinity, Infinity, -Infinity, -Infinity];
const redondear = (b) => (Number.isFinite(b[0]) ? b.map((v) => +v.toFixed(5)) : null);

// ---------------- Índices que se arman una sola vez ----------------

const AMENAZAS = [
  { amenaza: 'inundacion', re: /\b(inundac\w*|inunda\w*|cauces?|arroyos?|desbordamient\w*|rio|riberen\w*)\b/ },
  { amenaza: 'deslizamiento', re: /\b(laderas?|deslizamient\w*|derrumbe\w*|remocion|lomas?)\b/ },
  { amenaza: 'incendio_forestal', re: /\b(incendios?|forestal\w*|cobertura vegetal|quemas?|fuego)\b/ },
];
const RE_TODAS = /\btodas\b.*\bzonas\b|\btodas las amenazas\b|\btodo el mapa\b|\bver todo\b/;
const RE_VERBO_FILTRO = /\b(zonas?|muestr\w*|mostr\w*|ver|ensen\w*|filtr\w*|mapa|donde|cuales|resalt\w*|marc\w*)\b/;
const RE_INMUEBLE = /\binm-?\s?(\d{1,5})\b|\b(?:inmueble|predio)s?\s*(?:n(?:o|um(?:ero)?)?\.?\s*)?#?\s*(\d{1,5})\b/;
const RE_ZONA_ID = /\bz\s?([idf])\s?-?\s?(\d{1,2})\b/;
const RE_LLUVIA = /\b(llueve|llover\w*|lluvi\w*|llovi\w*|aguacer\w*|alertas?|precipitac\w*|tormenta\w*)\b|\d\s*(mm|milimetros?)\b/;
const RE_MM = /(\d+(?:[.,]\d+)?)\s*(?:mm|milimetros?)\b|\b(?:llueve|llueven|lluvia de|caen)\s+(\d+(?:[.,]\d+)?)\b/;
const RE_PROPAGACION = /\b(hasta donde (llega|llegaria|va)|si se (desborda|desbordara|incendia|incendiara|derrumba|viene abajo)|efecto (cascada|domino)|en cascada|propagac\w*|se propaga\w*|que (viviendas|casas|inmuebles) (caen|caerian|se afectan|afecta)|alcance del (desborde|incendio|deslizamiento))\b/;
// Verbos que delatan la amenaza aunque no se nombre («si se desborda», «si se incendia»).
const AMENAZA_VERBO = [
  { amenaza: 'inundacion', re: /\b(desborda\w*|crece el|creciente)\b/ },
  { amenaza: 'incendio_forestal', re: /\b(incendia\w*|quema\w*)\b/ },
  { amenaza: 'deslizamiento', re: /\b(derrumba\w*|viene abajo|se cae la loma)\b/ },
];
// Calidad de datos: «¿qué errores tenía la data?», «qué tan confiables son los datos», «qué se corrigió».
const RE_CALIDAD = /\b(errores|error en (la|los) (data|datos)|errad[oa]s?|calidad (de (los )?datos?|del dato|de la data)|la data|datos (sucios|malos|corregidos|validados|excluidos)|limpieza de (los )?datos|validac\w*|correccion(es)?|que se corrigio|duplicad\w*|confiab\w*|inconsistenc\w*)\b/;
const RE_INDICADORES =/\b(indicador\w*|como vamos|metas?|resumen|panorama|en general|balance|estadistic\w*|cifras generales)\b/;

const escaparRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const contienePalabra = (q, frase) => new RegExp(`(^|[^a-z0-9ñ])${escaparRe(frase)}([^a-z0-9ñ]|$)`).test(q);

export function crearIndices(datos) {
  const porId = new Map(datos.plan.map((z) => [z.id_zona, z]));
  const bboxZona = new Map();
  for (const f of datos.zonas.features || []) {
    const id = f.properties?.id_zona;
    if (!id) continue;
    if (!bboxZona.has(id)) bboxZona.set(id, VACIO());
    bboxDeGeometria(f.geometry, bboxZona.get(id));
  }
  // Alias por zona: nombre completo, nombre sin el tipo de amenaza y cada barrio (del plan y del GeoJSON).
  const alias = [];
  const agregarAlias = (texto, z) => {
    const a = normalizarTexto(texto).replace(/\s+/g, ' ');
    if (a.length >= 4 && !alias.some((x) => x.alias === a && x.id_zona === z.id_zona)) alias.push({ alias: a, id_zona: z.id_zona, tipo: z.tipo_amenaza, orden: z.orden });
  };
  const barriosGeo = new Map();
  for (const f of datos.zonas.features || []) {
    const p = f.properties || {};
    if (p.id_zona && p.barrios) barriosGeo.set(p.id_zona, String(p.barrios).split(',').map((s) => s.trim()));
  }
  for (const z of datos.plan) {
    agregarAlias(z.nombre_zona, z);
    agregarAlias(z.nombre_zona.replace(/^(inundaci[oó]n( ribere[nñ]a)?|ladera|cobertura vegetal)\s+/i, ''), z);
    for (const b of [...(z.barrios || []), ...(barriosGeo.get(z.id_zona) || [])]) agregarAlias(b, z);
  }
  alias.sort((a, b) => b.alias.length - a.alias.length || a.orden - b.orden);
  // Zona más prioritaria por amenaza (el plan viene ordenado por `orden`); '*' = la primera del plan.
  const primeraDe = new Map([['*', datos.plan[0]?.id_zona]]);
  for (const z of datos.plan) if (!primeraDe.has(z.tipo_amenaza)) primeraDe.set(z.tipo_amenaza, z.id_zona);
  return { porId, bboxZona, alias, primeraDe };
}

// ---------------- Enrutador de intenciones (determinista) ----------------

export function detectarIntencion(texto, idx) {
  const q = normalizarTexto(texto).replace(/\s+/g, ' ');
  const amenaza = AMENAZAS.find((a) => a.re.test(q))?.amenaza || null;

  // 1. Inmueble concreto
  const mi = q.match(RE_INMUEBLE);
  if (mi) return { intencion: 'inmueble', id: `INM-${(mi[1] || mi[2]).padStart(5, '0')}` };

  // Zona nombrada: por id (ZI-01, zi 1, ZD-03…) o por nombre de zona o barrio
  const mz = q.match(RE_ZONA_ID);
  const hits = mz ? [] : idx.alias.filter((a) => contienePalabra(q, a.alias));
  const zonaNombrada = mz ? `Z${mz[1].toUpperCase()}-${mz[2].padStart(2, '0')}`
    : hits.length ? ((amenaza && hits.find((h) => h.tipo === amenaza)) || hits[0]).id_zona : null;

  // 2. Calidad de los datos (validación en cada carga); acepta una zona nombrada
  if (RE_CALIDAD.test(q) || /^\/?calidad/.test(q.trim())) return { intencion: 'calidad', id_zona: zonaNombrada };

  // 3. Propagación (efecto cascada): zona nombrada, o la más prioritaria de la amenaza, o la primera del plan
  if (RE_PROPAGACION.test(q)) {
    const tipo = amenaza || AMENAZA_VERBO.find((a) => a.re.test(q))?.amenaza || null;
    const id = zonaNombrada || (tipo && idx.primeraDe.get(tipo)) || idx.primeraDe.get('*');
    return { intencion: 'propagacion', id_zona: id };
  }

  // 3. Lluvia / alerta temprana
  if (RE_LLUVIA.test(q)) {
    const mm = q.match(RE_MM);
    const v = mm ? Number((mm[1] || mm[2]).replace(',', '.')) : null;
    return { intencion: 'lluvia', mm: Number.isFinite(v) ? v : null };
  }

  // 4. Plan de una zona
  if (zonaNombrada) return { intencion: 'zona', id_zona: zonaNombrada };

  // 5. Filtrar por amenaza
  if (RE_TODAS.test(q)) return { intencion: 'filtrar', amenaza: 'todas' };
  if (amenaza && (RE_VERBO_FILTRO.test(q) || q.split(' ').length <= 4)) return { intencion: 'filtrar', amenaza };

  // 6. Indicadores
  if (RE_INDICADORES.test(q)) return { intencion: 'indicadores' };

  // 7. Pregunta libre (RAG)
  return { intencion: 'preguntar' };
}

// ---------------- Lluvia ----------------

/** Filas de la tarjeta de lluvia. Solo zonas con umbral (las de incendio no tienen). */
function filasLluvia(datos, mm) {
  if (mm !== null) {
    return datos.plan.filter((z) => z.umbral_lluvia_mm_h !== null && z.umbral_lluvia_mm_h !== undefined).map((z) => {
      const umbral = Number(z.umbral_lluvia_mm_h);
      return { id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, umbral, mm, pct_umbral: Math.round((100 * mm) / umbral), en_alerta: umbral <= mm, accion: z.alerta_temprana?.accion ?? null };
    }).sort((a, b) => b.pct_umbral - a.pct_umbral);
  }
  // Sin número: hora de mayor lluvia del mes, como /api/alertas/lluvia. Una fila por zona (la estación más alta).
  const accionDe = (id) => datos.plan.find((z) => z.id_zona === id)?.alerta_temprana?.accion ?? null;
  const porZona = new Map();
  for (const f of alertasLluvia(datos)) {
    if (f.umbral === null) continue;
    const prev = porZona.get(f.id_zona);
    if (!prev || (f.lluvia_mm_h ?? -1) > (prev.mm ?? -1)) {
      porZona.set(f.id_zona, { id_zona: f.id_zona, nombre_zona: f.nombre_zona, tipo_amenaza: f.tipo_amenaza, umbral: f.umbral, mm: f.lluvia_mm_h, pct_umbral: f.pct_umbral, en_alerta: f.en_alerta, accion: accionDe(f.id_zona), estacion: f.estacion, fecha_hora: f.fecha_hora });
    }
  }
  return [...porZona.values()].sort((a, b) => Number(b.en_alerta) - Number(a.en_alerta) || (b.pct_umbral ?? -1) - (a.pct_umbral ?? -1));
}

// ---------------- Propagación (efecto cascada) ----------------

/**
 * Resultado de server/datos/propagacion.js para una zona. Acepta `datos.propagacion` como función (id → resultado,
 * también async), Map, arreglo de resultados u objeto indexado por id_zona. Si no existe, devuelve null.
 */
async function propagacionDe(datos, idZona) {
  const p = datos.propagacion;
  if (!p) return null;
  if (typeof p === 'function') return (await p(idZona)) ?? null;
  if (p instanceof Map) return p.get(idZona) ?? null;
  if (Array.isArray(p)) return p.find((x) => x?.id_zona === idZona) ?? null;
  if (typeof p === 'object') return p[idZona] ?? null;
  return null;
}

const CLAVES_PRIVADAS = new Set(['id_inmueble', 'id_hogar', 'lat', 'lon', 'latitud', 'longitud', 'telefono', 'telefono_enmascarado', 'expuestas']);
/** Copia sin identificadores ni coordenadas de viviendas (rol publico). */
function sinPrivados(v) {
  if (Array.isArray(v)) return v.map(sinPrivados);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !CLAVES_PRIVADAS.has(k)).map(([k, x]) => [k, sinPrivados(x)]));
}
/** GeoJSON para el rol publico: sin puntos ni elementos de una vivienda; propiedades sin datos privados. */
function geojsonPublico(g) {
  if (!g || !Array.isArray(g.features)) return null;
  const esVivienda = (f) => /Point$/.test(f.geometry?.type || '') || f.properties?.id_inmueble !== undefined;
  return { ...g, features: g.features.filter((f) => !esVivienda(f)).map((f) => ({ ...f, properties: sinPrivados(f.properties || {}) })) };
}
/** Agregados de `expuestas` que sí puede ver el público: viviendas por salto y por nivel. */
function agregadosExpuestas(expuestas = []) {
  const porSalto = new Map(), porNivel = {};
  for (const e of expuestas) {
    porSalto.set(e.salto, (porSalto.get(e.salto) || 0) + 1);
    if (e.nivel) porNivel[e.nivel] = (porNivel[e.nivel] || 0) + 1;
  }
  return {
    expuestas_por_salto: [...porSalto].sort((a, b) => a[0] - b[0]).map(([salto, viviendas]) => ({ salto, viviendas })),
    expuestas_por_nivel: porNivel,
    distancia_max_m: expuestas.length ? Math.max(...expuestas.map((e) => Number(e.distancia_m) || 0)) : 0,
  };
}

// ---------------- Ruta ----------------

const R1M = 'riesgo alto no mitigable (SGC 2016 §6.3, Decreto 1807 art. 18)';
const AVISO_PRIVACIDAD = 'Por la Ley 1581 de 2012 (protección de datos personales), en el rol público solo se muestran cifras agregadas por zona o barrio. Los datos de una vivienda o de un hogar concreto solo los ve el rol funcionario.';

export function crearChat(datos) {
  const idx = crearIndices(datos);
  const inmueble = (id) => datos.inmuebles.find((x) => x.id_inmueble.toUpperCase() === id.toUpperCase());
  const tarjetaZona = (z) => ({ id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, criticos: z.criticos, inmuebles: z.inmuebles, personas: z.personas, medida_principal: z.medida_principal, orden: z.orden });
  const bboxDe = (ids) => {
    const b = VACIO();
    for (const id of ids) {
      const z = idx.bboxZona.get(id);
      if (z) { b[0] = Math.min(b[0], z[0]); b[1] = Math.min(b[1], z[1]); b[2] = Math.max(b[2], z[2]); b[3] = Math.max(b[3], z[3]); }
    }
    return redondear(b);
  };

  return async function chat(ctx) {
    const t0 = Date.now();
    const body = await leerBody(ctx.req, MAX_BODY);
    const texto = ultimoTextoUsuario(body.messages).slice(0, MAX_PREGUNTA);
    if (!texto) throw new ErrorHttp(400, 'Falta el mensaje del usuario: se espera { messages: UIMessage[] } con un mensaje role "user" y partes de texto.');
    const rol = ctx.rol;
    const int = detectarIntencion(texto, idx);
    const meta = { intencion: int.intencion, rol };
    let origen = null, msPrimerData = null, msPrimerTexto = null;

    const stream = createUIMessageStream({
      onError: (e) => { console.error('[chat]', e); return 'No pude responder. Intente de nuevo.'; },
      async execute({ writer }) {
        const data = (nombre, valor) => {
          writer.write({ type: `data-${nombre}`, id: nombre, data: valor });
          if (msPrimerData === null) msPrimerData = Date.now() - t0;
        };
        let nTexto = 0;
        const textoId = () => `texto-${nTexto}`;
        const abrir = () => writer.write({ type: 'text-start', id: textoId() });
        const delta = (t) => {
          if (!t) return;
          writer.write({ type: 'text-delta', id: textoId(), delta: t });
          if (msPrimerTexto === null) msPrimerTexto = Date.now() - t0;
        };
        const cerrar = () => { writer.write({ type: 'text-end', id: textoId() }); nTexto++; };
        const textoFijo = (t) => { abrir(); delta(t); cerrar(); };
        // `extra(texto)` puede devolver una frase obligatoria que se agrega si el modelo no la dijo.
        const ia = async (tarea, extra) => {
          abrir();
          const r = await transmitir(tarea, delta);
          const falta = extra?.(r.texto);
          if (falta) delta(falta);
          cerrar();
          origen = r.origen;
          meta.modelo = r.modelo;
        };

        writer.write({ type: 'start', messageMetadata: { ...meta } });

        switch (int.intencion) {
          case 'filtrar': {
            const zonas = datos.plan.filter((z) => int.amenaza === 'todas' || z.tipo_amenaza === int.amenaza);
            const ids = zonas.map((z) => z.id_zona);
            data('accion', { tipo: 'filtrar', amenaza: int.amenaza, zonas: ids, bbox: bboxDe(ids) });
            data('tarjeta', { tipo: 'zonas', datos: zonas.map(tarjetaZona) });
            const t = resumenZonas(datos, int.amenaza, zonas);
            data('fuentes', t.fuentes);
            await ia(t);
            break;
          }

          case 'inmueble': {
            if (rol !== 'funcionario') {
              data('tarjeta', { tipo: 'aviso_privacidad', datos: { mensaje: AVISO_PRIVACIDAD } });
              textoFijo(`${AVISO_PRIVACIDAD} Puedo mostrarle, en cambio, el plan y las cifras de una zona o de un barrio: por ejemplo, «plan para San Isidro» o «zonas de inundación».`);
              origen = 'privacidad';
              break;
            }
            const x = inmueble(int.id);
            if (!x) { textoFijo(`No encontré el inmueble ${int.id}. Los códigos tienen la forma INM-00001.`); origen = 'sin_datos'; break; }
            const { hogares, ...sinHogares } = x; // eslint-disable-line no-unused-vars
            data('accion', { tipo: 'inmueble', id: x.id_inmueble, lat: x.lat, lon: x.lon, id_zona: x.id_zona });
            data('tarjeta', { tipo: 'inmueble', datos: sinHogares });
            const t = tareas.explicar(datos, x);
            data('fuentes', t.fuentes);
            // R1M (modelo 1.2.0): la reubicación se justifica con la norma, aunque el LLM lo omita.
            await ia(t, (dicho) => (x.regla_medida === 'R1M' && !/1807/.test(dicho) ? ` Se reubica porque es ${R1M}.` : null));
            break;
          }

          case 'zona': {
            const z = idx.porId.get(int.id_zona);
            if (!z) { textoFijo(`No encontré la zona ${int.id_zona}. Las zonas del plan son: ${datos.plan.map((p) => p.id_zona).join(', ')}.`); origen = 'sin_datos'; break; }
            data('accion', { tipo: 'zona', id_zona: z.id_zona, bbox: bboxDe([z.id_zona]) });
            data('tarjeta', { tipo: 'plan', datos: z });
            const t = tareas.planZona(datos, z);
            data('fuentes', t.fuentes);
            await ia(t);
            break;
          }

          case 'indicadores': {
            data('accion', { tipo: 'general' });
            data('tarjeta', { tipo: 'indicadores', datos: datos.indicadores });
            const t = resumenIndicadores(datos);
            data('fuentes', t.fuentes);
            await ia(t);
            break;
          }

          case 'calidad': {
            const c = datos.calidad;
            if (!c) { textoFijo('La validación de datos no está disponible en este servidor.'); origen = 'sin_datos'; break; }
            const z = int.id_zona && idx.porId.get(int.id_zona);
            const { registro, ...resumen } = c;
            const tarjeta = { ...resumen, por_regla: resumen.por_regla.map(({ ejemplo, ...x }) => x), id_zona: z ? z.id_zona : null }; // eslint-disable-line no-unused-vars
            let delZona = null;
            if (z) {
              const ids = new Set(datos.inmuebles.filter((x) => x.id_zona === z.id_zona).map((x) => x.id_inmueble));
              delZona = registro.filter((r) => r.tabla === 'inmuebles' && ids.has(r.id_registro));
              data('accion', { tipo: 'zona', id_zona: z.id_zona, bbox: bboxDe([z.id_zona]) });
            } else data('accion', { tipo: 'general' });
            // Funcionario: además los casos concretos (con id del registro). Público: solo agregados (Ley 1581).
            if (rol === 'funcionario') tarjeta.registro = (delZona ?? registro).filter((r) => r.regla !== 'construccion_2026').slice(0, 50);
            data('tarjeta', { tipo: 'calidad', datos: tarjeta });
            data('fuentes', [{ n: 1, fuente: 'Validación de datos en cada carga (GET /api/calidad)' }]);
            textoFijo(explicarCalidad(c, z ? z.id_zona : null, delZona));
            origen = 'reglas';
            break;
          }

          case 'lluvia': {
            const filas = filasLluvia(datos, int.mm);
            const enAlerta = filas.filter((f) => f.en_alerta);
            const mmAccion = int.mm !== null ? int.mm : Math.max(0, ...filas.map((f) => f.mm ?? 0));
            data('accion', { tipo: 'lluvia', zonas_en_alerta: enAlerta.map((f) => f.id_zona), mm: mmAccion, origen: int.mm !== null ? 'usuario' : 'estaciones', fecha_hora: int.mm !== null ? null : filas[0]?.fecha_hora ?? null });
            data('tarjeta', { tipo: 'lluvia', datos: filas });
            const lista = enAlerta.slice(0, 5).map((f) => `${f.nombre_zona} (umbral ${f.umbral} mm/h)`).join(', ');
            const cab = int.mm !== null ? `Con ${mmAccion} mm/h` : `En la hora de más lluvia registrada (${filas[0]?.fecha_hora ?? 's.d.'}, hasta ${mmAccion} mm/h según las estaciones)`;
            textoFijo(enAlerta.length
              ? `${cab}, ${enAlerta.length} de ${filas.length} zonas igualan o superan su umbral de alerta: ${lista}${enAlerta.length > 5 ? ' y otras' : ''}. ` +
                (rol === 'funcionario' ? 'Puede simular el aviso a los hogares de cada zona desde la tarjeta; solo se envía a quienes aceptaron notificaciones.' : 'Siga las indicaciones de los organismos de socorro y aléjese de cauces y laderas. Línea de emergencias: 123.')
              : `${cab}, ninguna de las ${filas.length} zonas llega a su umbral de alerta. La más cercana es ${filas[0]?.nombre_zona ?? 's.d.'} (${filas[0]?.pct_umbral ?? 's.d.'} % de su umbral).`);
            origen = 'reglas';
            break;
          }

          case 'propagacion': {
            const z = idx.porId.get(int.id_zona);
            let p = null;
            try { p = z ? await propagacionDe(datos, z.id_zona) : null; } catch (e) { console.error('[chat] propagación', e); }
            if (!z || !p) {
              if (z) data('accion', { tipo: 'zona', id_zona: z.id_zona, bbox: bboxDe([z.id_zona]) });
              textoFijo(z ? `Cálculo no disponible: la propagación (efecto cascada) de ${z.nombre_zona} (${z.id_zona}) todavía no está calculada en este servidor.`
                : `Cálculo no disponible: no encontré la zona ${int.id_zona}.`);
              origen = 'sin_datos';
              break;
            }
            const agg = agregadosExpuestas(p.expuestas);
            const publico = rol !== 'funcionario';
            const geo = publico ? geojsonPublico(p.geojson) : (p.geojson ?? null);
            const bboxGeo = geo?.features?.length ? redondear(geo.features.reduce((b, f) => bboxDeGeometria(f.geometry, b), VACIO())) : null;
            data('accion', { tipo: 'propagacion', id_zona: z.id_zona, geojson: geo, bbox: bboxGeo || bboxDe([z.id_zona]) });
            data('tarjeta', { tipo: 'propagacion', datos: publico ? { ...sinPrivados(p), ...agg, geojson: geo } : { ...p, ...agg } });
            const t = tareaPropagacion(datos, z, p, agg);
            data('fuentes', t.fuentes);
            await ia(t);
            break;
          }

          default: {
            const t = await tareas.preguntar(datos, texto, rol);
            data('fuentes', t.fuentes);
            meta.busqueda = t.busqueda;
            await ia(t);
          }
        }

        writer.write({ type: 'finish', messageMetadata: { ...meta, origen, ms: Date.now() - t0, ms_primer_data: msPrimerData, ms_primer_texto: msPrimerTexto } });
        console.log(`[chat] ${rol} ${int.intencion}${int.amenaza ? ':' + int.amenaza : ''}${int.id || int.id_zona ? ':' + (int.id || int.id_zona) : ''} → ${origen}; data ${msPrimerData ?? '-'} ms, texto ${msPrimerTexto ?? '-'} ms, total ${Date.now() - t0} ms`);
      },
    });

    await pipeUIMessageStreamToResponse({ response: ctx.res, stream });
  };
}
