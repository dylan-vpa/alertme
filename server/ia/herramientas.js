// Herramientas del agente de AlertMe: un solo registro que sirve a los dos motores de QVAC.
//
//  - QVAC Fabric (OpenAI-compatible): `tools` nativas. paraFabric(rol) da las definiciones y tool_choice;
//    acumularToolCalls() junta los trozos de `delta.tool_calls` del SSE; interpretarFabric() valida el resultado.
//  - Modelo local (Qwen3 1.7B en CPU): no hay tools nativas en el SDK, así que se le muestra el catálogo en el
//    sistema (promptLocal) y se le pide UNA línea JSON {"herramienta": …, "argumentos": {…}}; interpretarLocal()
//    la extrae y la valida con el mismo esquema. decidirLocal() hace las dos cosas con un generador inyectado.
//
// Reglas que no dependen del modelo (las aplica validar/ejecutar, nunca el prompt):
//  - Rol: cada herramienta dice qué roles de datos la pueden usar (funcionario, campo, publico).
//  - Privacidad: explicar_vivienda trabaja con datos de un inmueble y es `soloLocal`: nunca se ofrece a Fabric ni
//    su resultado sale del equipo (la misma regla que aptaFabric en fabric.js).
//  - preparar_aviso solo crea un BORRADOR con requiere_aprobacion: true. Ninguna herramienta envía mensajes.
//  - consultar_clima_zona usa la API de clima que se le pase en el contexto; sin ella responde «no disponible»
//    en vez de inventar datos.
import { randomUUID } from 'node:crypto';
import { buscarDireccion } from '../api/ubicacion.js';
import { agregar } from '../api/privacidad.js';
import { buscarBarrioPot, entornoBarrio, textoBarrio } from '../datos_abiertos/barranquilla.js';
import { CRITERIOS, compararCriterios, leerMonto, montoParaMeta, planVisitas, proyectarPlan, simularPresupuesto } from '../datos/escenarios.js';

const RE_ZONA = '^Z[A-Z]-\\d{2}$';
const RE_INMUEBLE = '^INM-\\d{3,5}$';
const RE_NUMERO = '^\\d{1,2}$';

/** Paneles de la app (web/src/components/BarraSuperior.tsx → VISTAS) que el agente puede abrir, con quién los ve. */
export const PANELES = {
  chat: ['funcionario', 'campo', 'publico'],
  mapa: ['funcionario', 'campo', 'publico'],
  plan: ['funcionario', 'campo', 'publico'],
  indicadores: ['funcionario', 'campo', 'publico'],
  lluvia: ['funcionario', 'campo', 'publico'],
  calidad: ['funcionario', 'campo', 'publico'],
  prioridad: ['funcionario'],
  finanzas: ['funcionario'],
  config: ['funcionario'],
  'plan-territorial': ['funcionario', 'campo'],
  ciclo: ['funcionario'],
  campanas: ['funcionario'],
  ciudadania: ['funcionario'],
  'agente-ciudadano': ['funcionario'],
  predio: ['funcionario', 'campo'],
  escenarios: ['funcionario', 'campo'],
  casos: ['funcionario'],
};
export const AMENAZAS_MAPA = ['inundacion', 'deslizamiento', 'incendio_forestal', 'todas'];
const archivo = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();

/** Acción de descarga del PDF del plan: el navegador lo pide con la sesión (BotonDescarga / descargarDocumento). */
export function documentoPlan(datos, idZona) {
  if (!idZona) return { tipo: 'documento', ruta: '/api/documentos/plan', nombre: 'plan-de-prevencion-territorial', titulo: 'Plan de prevención y acción territorial (todas las zonas)' };
  const z = zonaDe(datos, idZona);
  return z ? { tipo: 'documento', ruta: `/api/documentos/plan/${z.id_zona}`, nombre: `plan-${archivo(z.id_zona)}-${archivo(z.nombre_zona)}`, titulo: `Plan de gestión del riesgo de ${z.nombre_zona} (${z.id_zona})` } : null;
}

/**
 * Datos de un barrio: los del POT real (datos abiertos) y, si está en la muestra, sus cifras agregadas de riesgo.
 * Nunca datos de una vivienda u hogar. null si no se reconoce el barrio.
 */
export function datosBarrio(datos, texto) {
  const q = String(texto ?? '');
  const sinT = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const enMuestra = [...new Set(datos.inmuebles.map((x) => x.barrio).filter(Boolean))].sort((a, b) => b.length - a.length).find((b) => sinT(q).includes(sinT(b)));
  const pot = buscarBarrioPot(q) ?? (enMuestra ? buscarBarrioPot(enMuestra) : null);
  if (!pot && !enMuestra) return null;
  const e = pot ? entornoBarrio(pot, datos) : null;
  const ag = enMuestra ? agregar(datos, 'barrio').find((a) => a.clave === enMuestra) : null;
  const zonas = new Set([...(e?.zonas_muestra ?? []), ...datos.inmuebles.filter((x) => x.barrio === enMuestra).map((x) => x.id_zona)]);
  return {
    encontrado: true, nombre: pot ?? enMuestra, localidad: e?.localidad ?? ag?.localidad ?? null,
    pot: e ? { area_ha: e.area_ha, sectores: e.sectores, vecinos: e.vecinos, arroyos: e.arroyos.slice(0, 4), proteccion: e.proteccion, cienagas: e.cienagas, plan_comunitario: e.plan_comunitario, centro: e.centro, bbox: e.bbox } : null,
    texto_pot: e ? textoBarrio(e, { max: 700 }) : null,
    muestra: ag ? { barrio: ag.clave, viviendas: ag.inmuebles, personas: ag.personas, por_nivel: Object.fromEntries(Object.entries(ag.por_nivel).map(([k, v]) => [k, typeof v === 'object' ? v?.inmuebles ?? 0 : v])), puntaje_promedio: ag.puntaje_promedio } : null,
    zonas: datos.plan.filter((z) => zonas.has(z.id_zona)).map((z) => ({ id_zona: z.id_zona, nombre_zona: z.nombre_zona, tipo_amenaza: z.tipo_amenaza, orden: z.orden, medida_principal: z.medida_principal, criticos: z.criticos })),
    fuente: [e && 'Datos abiertos de Barranquilla (POT, arroyos, planes comunitarios)', ag && 'Agregados de la muestra por barrio'].filter(Boolean).join(' y '),
  };
}

/** Acción de mapa para un barrio: sus zonas de la muestra o, si no tiene, su contorno real. */
export function accionBarrio(b) {
  if (b.zonas.length) return { tipo: 'filtrar', amenaza: 'todas', zonas: b.zonas.map((z) => z.id_zona), ...(b.pot?.bbox ? { bbox: b.pot.bbox } : {}) };
  if (b.pot?.centro) return { tipo: 'punto', lon: b.pot.centro[0], lat: b.pot.centro[1], zoom: 15, bbox: b.pot.bbox, etiqueta: b.nombre };
  return null;
}

export const CANALES_AVISO = ['whatsapp', 'sms', 'voz'];
const MAX_MENSAJE = 320;

const zonaDe = (datos, id) => datos.plan.find((z) => z.id_zona === id);
const amenaza = (t) => ({ inundacion: 'inundación', deslizamiento: 'deslizamiento', incendio_forestal: 'incendio forestal' }[t] || t);

export const HERRAMIENTAS = [
  {
    nombre: 'consultar_plan_zona',
    descripcion: 'Devuelve el plan de intervención de una zona de amenaza: orden, medida principal, personas cubiertas, inmuebles críticos antes y después, costo y umbral de lluvia.',
    parametros: {
      type: 'object',
      properties: { id_zona: { type: 'string', pattern: RE_ZONA, description: 'Código de la zona, p. ej. ZI-06' } },
      required: ['id_zona'], additionalProperties: false,
    },
    roles: ['funcionario'],
    efecto: 'lectura',
    ejecutar({ id_zona }, { datos }) {
      const z = zonaDe(datos, id_zona);
      if (!z) return { encontrado: false, motivo: `No existe la zona ${id_zona}` };
      return {
        encontrado: true, id_zona: z.id_zona, nombre: z.nombre_zona, amenaza: amenaza(z.tipo_amenaza), localidad: z.localidad,
        barrios: z.barrios, orden: z.orden, de: datos.plan.length, medida_principal: z.medida_principal,
        inmuebles: z.inmuebles, personas: z.personas, criticos: z.criticos, criticos_post: z.criticos_post,
        personas_vulnerables_criticas: z.personas_vulnerables_criticas, costo_total_cop: z.costo_total_cop,
        umbral_lluvia_mm_h: z.umbral_lluvia_mm_h ?? null, regla: z.regla,
        fuente: `Plan por zona ${z.id_zona} (modelo ${datos.modelo?.version ?? 'sin versión'})`,
      };
    },
  },
  {
    nombre: 'explicar_vivienda',
    descripcion: 'Explica el puntaje de riesgo de un inmueble: nivel, factores que más aportan, medida recomendada y puntaje después de la medida. Solo con el modelo local.',
    parametros: {
      type: 'object',
      properties: { id_inmueble: { type: 'string', pattern: RE_INMUEBLE, description: 'Código del inmueble, p. ej. INM-00291' } },
      required: ['id_inmueble'], additionalProperties: false,
    },
    roles: ['funcionario'],
    soloLocal: true,
    efecto: 'lectura',
    ejecutar({ id_inmueble }, { datos }) {
      const x = datos.inmuebles.find((i) => i.id_inmueble === id_inmueble);
      if (!x) return { encontrado: false, motivo: `No existe el inmueble ${id_inmueble}` };
      // Sin hogares, teléfonos ni documentos: solo lo que ya muestra la explicación del puntaje.
      return {
        encontrado: true, id_inmueble: x.id_inmueble, barrio: x.barrio, id_zona: x.id_zona, amenaza: amenaza(x.tipo_amenaza),
        puntaje: x.puntaje, nivel: x.nivel, posicion: x.posicion, de: datos.inmuebles.length,
        factores: x.contribuciones.slice(0, 3).map((c) => ({ factor: c.etiqueta, valor: c.valor ?? null, puntos: c.aporte })),
        medida: x.medida, puntaje_post: x.puntaje_post, nivel_post: x.nivel_post,
        fuente: `Modelo de riesgo, inmueble ${x.id_inmueble}`,
      };
    },
  },
  {
    nombre: 'abrir_panel',
    descripcion: 'Abre un panel o ventana de la app al lado del chat: mapa, plan por zona, plan territorial de prevención, indicadores, alerta por lluvia, ciclo de alertas, lista priorizada, calidad de datos, campañas, ciudadanía, agente ciudadano, predio por dirección o configuración. Opcionalmente centrado en una zona.',
    parametros: {
      type: 'object',
      properties: {
        panel: { type: 'string', enum: Object.keys(PANELES), description: 'Panel que se abre' },
        id_zona: { type: 'string', pattern: RE_ZONA, description: 'Zona en la que se centra el panel (opcional)' },
        direccion: { type: 'string', maxLength: 120, description: 'Solo para el panel predio: dirección que se busca (opcional)' },
      },
      required: ['panel'], additionalProperties: false,
    },
    roles: ['funcionario', 'campo', 'publico'],
    efecto: 'interfaz',
    ejecutar({ panel, id_zona, direccion }, { rol, datos }) {
      if (!PANELES[panel].includes(rol)) return { abierto: false, motivo: `El panel ${panel} no está disponible para este rol` };
      if (id_zona && !zonaDe(datos, id_zona)) return { abierto: false, motivo: `No existe la zona ${id_zona}` };
      // La interfaz ejecuta la acción; el servidor solo la valida.
      return { abierto: true, accion: { tipo: 'abrir_panel', panel, ...(id_zona ? { id_zona } : {}), ...(direccion && panel === 'predio' ? { direccion } : {}) } };
    },
  },
  {
    nombre: 'mostrar_en_mapa',
    descripcion: 'Lleva el mapa a una zona de amenaza o muestra todas las zonas de un tipo de amenaza (inundación, deslizamiento, incendio forestal o todas).',
    parametros: {
      type: 'object',
      properties: {
        id_zona: { type: 'string', pattern: RE_ZONA, description: 'Zona a la que va el mapa (opcional)' },
        amenaza: { type: 'string', enum: AMENAZAS_MAPA, description: 'Tipo de amenaza que se filtra (opcional)' },
      },
      required: [], additionalProperties: false,
    },
    roles: ['funcionario', 'campo', 'publico'],
    efecto: 'interfaz',
    ejecutar({ id_zona, amenaza: am }, { datos }) {
      if (id_zona) {
        const z = zonaDe(datos, id_zona);
        if (!z) return { mostrado: false, motivo: `No existe la zona ${id_zona}` };
        return { mostrado: true, nombre: z.nombre_zona, accion: { tipo: 'zona', id_zona } };
      }
      const tipo = am ?? 'todas';
      const zonas = datos.plan.filter((z) => tipo === 'todas' || z.tipo_amenaza === tipo).map((z) => z.id_zona);
      return { mostrado: true, amenaza: tipo, zonas: zonas.length, accion: { tipo: 'filtrar', amenaza: tipo, zonas } };
    },
  },
  {
    nombre: 'descargar_plan_pdf',
    descripcion: 'Descarga en PDF el plan de gestión del riesgo: el de una zona (con id_zona) o el plan de prevención y acción territorial completo (sin id_zona).',
    parametros: {
      type: 'object',
      properties: { id_zona: { type: 'string', pattern: RE_ZONA, description: 'Zona del plan (opcional; sin ella, el plan completo)' } },
      required: [], additionalProperties: false,
    },
    roles: ['funcionario', 'campo'],
    efecto: 'documento',
    ejecutar({ id_zona }, { datos }) {
      const doc = documentoPlan(datos, id_zona);
      if (!doc) return { listo: false, motivo: `No existe la zona ${id_zona}` };
      return { listo: true, titulo: doc.titulo, accion: doc, tarjeta: { tipo: 'documento', datos: doc } };
    },
  },
  {
    nombre: 'consultar_direccion',
    descripcion: 'Ubica una dirección de Barranquilla (Calle 72 # 46-30) o un lugar y dice si cae dentro, cerca o fuera de una zona de amenaza, con su barrio, el arroyo más cercano y el punto de encuentro del plan comunitario.',
    parametros: {
      type: 'object',
      properties: { texto: { type: 'string', maxLength: 160, description: 'La dirección o el lugar, como lo escribió la persona' } },
      required: ['texto'], additionalProperties: false,
    },
    roles: ['funcionario', 'campo', 'publico'],
    efecto: 'lectura',
    async ejecutar({ texto }, { datos, buscar = buscarDireccion }) {
      const r = await buscar(datos, texto);
      return resultadoDireccion(r);
    },
  },
  {
    nombre: 'consultar_barrio',
    descripcion: 'Datos de un barrio de Barranquilla: localidad, área, arroyos, suelo de protección, plan comunitario de gestión del riesgo con puntos de encuentro y, si está en los datos, cuántas viviendas tiene en cada nivel de riesgo y sus zonas de amenaza.',
    parametros: {
      type: 'object',
      properties: { nombre: { type: 'string', maxLength: 80, description: 'Nombre del barrio, p. ej. Rebolo' } },
      required: ['nombre'], additionalProperties: false,
    },
    roles: ['funcionario', 'campo', 'publico'],
    efecto: 'lectura',
    ejecutar({ nombre }, { datos }) {
      const b = datosBarrio(datos, nombre);
      if (!b) return { encontrado: false, motivo: `No encontré el barrio «${nombre}» entre los 189 barrios del POT ni en los datos` };
      const accion = accionBarrio(b);
      return { ...b, ...(accion ? { accion } : {}), tarjeta: { tipo: 'barrio', datos: b } };
    },
  },
  {
    nombre: 'abrir_inmueble',
    descripcion: 'Abre la ficha de detalle de un inmueble y lleva el mapa a él. Solo con el modelo local.',
    parametros: {
      type: 'object',
      properties: { id_inmueble: { type: 'string', pattern: RE_INMUEBLE, description: 'Código del inmueble, p. ej. INM-00291' } },
      required: ['id_inmueble'], additionalProperties: false,
    },
    roles: ['funcionario'],
    soloLocal: true,
    efecto: 'interfaz',
    ejecutar({ id_inmueble }, { datos }) {
      const x = datos.inmuebles.find((i) => i.id_inmueble === id_inmueble);
      if (!x) return { abierto: false, motivo: `No existe el inmueble ${id_inmueble}` };
      return { abierto: true, id_inmueble, barrio: x.barrio, accion: { tipo: 'inmueble', id: x.id_inmueble, lat: x.lat, lon: x.lon, id_zona: x.id_zona, abrir: true } };
    },
  },
  {
    nombre: 'simular_presupuesto',
    descripcion: 'Dice qué zonas y viviendas del plan se pueden financiar con un presupuesto dado, cuántos inmuebles críticos y personas vulnerables bajan de nivel y qué queda pendiente. Compara los criterios de priorización.',
    parametros: {
      type: 'object',
      properties: {
        monto: { type: 'string', maxLength: 40, description: 'Presupuesto en pesos, como lo dijo la persona: «5.000 millones», «12 mil millones»' },
        meta: { type: 'string', pattern: '^\\d{1,3}$', description: 'En vez de monto: % de la meta de reducción de críticos que se quiere lograr; responde cuánto dinero hace falta' },
        criterio: { type: 'string', enum: Object.keys(CRITERIOS), description: 'orden (del plan), eficiencia (más críticos por peso) o vulnerables (más niños, adultos mayores y personas con discapacidad)' },
      },
      required: [], additionalProperties: false,
    },
    roles: ['funcionario'],
    efecto: 'lectura',
    ejecutar({ monto, meta, criterio = 'orden' }, { datos }) {
      let m = monto ? leerMonto(monto) : null, objetivo = null;
      if (!m && meta) { objetivo = montoParaMeta(datos, meta, { criterio }); m = objetivo.monto_cop; }
      if (!m) return { calculado: false, motivo: monto ? `No entendí el monto «${monto}». Escríbalo así: 5.000 millones.` : 'Diga el monto (por ejemplo, 5.000 millones) o la meta (por ejemplo, la mitad de los críticos).' };
      const s = simularPresupuesto(datos, m, { criterio });
      const comparacion = compararCriterios(datos, m);
      const zonas = s.zonas.filter((z) => z.asignado_cop > 0).map((z) => z.id_zona);
      const d = { ...s, comparacion, ...(objetivo ? { meta_pedida_pct: objetivo.meta_pct } : {}) };
      return { calculado: true, ...d, accion: zonas.length ? { tipo: 'filtrar', amenaza: 'todas', zonas } : null,
        panel: { panel: 'escenarios', monto: String(m), criterio }, tarjeta: { tipo: 'presupuesto', datos: d } };
    },
  },
  {
    nombre: 'proyectar_plan',
    descripcion: 'Qué pasa si se aplica el plan de prevención (o lo que alcance con un presupuesto): inmuebles y personas por nivel antes y después, personas vulnerables en riesgo crítico, cómo baja cada componente del riesgo (amenaza, vulnerabilidad, exposición) y afectados esperados por año.',
    parametros: {
      type: 'object',
      properties: {
        id_zona: { type: 'string', pattern: RE_ZONA, description: 'Zona (opcional; sin ella, todo el territorio)' },
        monto: { type: 'string', maxLength: 40, description: 'Presupuesto (opcional): «5.000 millones»' },
      },
      required: [], additionalProperties: false,
    },
    roles: ['funcionario', 'campo'],
    efecto: 'lectura',
    ejecutar({ id_zona, monto }, { datos }) {
      const m = monto ? leerMonto(monto) : null;
      const p = proyectarPlan(datos, { idZona: id_zona ?? null, monto: m });
      if (!p) return { calculado: false, motivo: `No existe la zona ${id_zona}` };
      return { calculado: true, ...p, accion: id_zona ? { tipo: 'zona', id_zona } : { tipo: 'general' },
        panel: { panel: 'escenarios', ...(id_zona ? { zona: id_zona } : {}), ...(m ? { monto: String(m) } : {}) }, tarjeta: { tipo: 'proyeccion', datos: p } };
    },
  },
  {
    nombre: 'plan_visitas',
    descripcion: 'Plan de visitas de Campo según la capacidad diaria: jornadas con las visitas más urgentes (sin visita técnica, construcciones nuevas, riesgo crítico o alto), agrupadas por cercanía y en orden de ruta. Solo con el modelo local.',
    parametros: {
      type: 'object',
      properties: {
        id_zona: { type: 'string', pattern: RE_ZONA, description: 'Zona (opcional)' },
        visitas_dia: { type: 'string', pattern: RE_NUMERO, description: 'Visitas que el equipo alcanza a hacer por día (por defecto 8)' },
        dias: { type: 'string', pattern: RE_NUMERO, description: 'Días a planear (por defecto 5)' },
      },
      required: [], additionalProperties: false,
    },
    roles: ['campo', 'funcionario'],
    soloLocal: true,
    efecto: 'lectura',
    ejecutar({ id_zona, visitas_dia, dias }, { datos, registradas = [] }) {
      if (id_zona && !zonaDe(datos, id_zona)) return { calculado: false, motivo: `No existe la zona ${id_zona}` };
      const p = planVisitas(datos, { zona: id_zona ?? null, porDia: visitas_dia ?? 8, dias: dias ?? 5, registradas });
      const zonas = [...new Set(p.jornadas.flatMap((j) => j.zonas))];
      const primera = p.jornadas[0]?.visitas[0];
      return { calculado: true, ...p,
        accion: primera ? { tipo: 'filtrar', amenaza: 'todas', zonas } : null,
        tarjeta: { tipo: 'plan_visitas', datos: p } };
    },
  },
  {
    nombre: 'consultar_clima_zona',
    descripcion: 'Consulta la lluvia actual y el pronóstico de una zona frente a su umbral de alerta.',
    parametros: {
      type: 'object',
      properties: { id_zona: { type: 'string', pattern: RE_ZONA, description: 'Código de la zona, p. ej. ZI-06' } },
      required: ['id_zona'], additionalProperties: false,
    },
    roles: ['funcionario', 'campo'],
    efecto: 'lectura',
    async ejecutar({ id_zona }, { datos, clima }) {
      const z = zonaDe(datos, id_zona);
      if (!z) return { disponible: false, motivo: `No existe la zona ${id_zona}` };
      if (typeof clima?.zona !== 'function') return { disponible: false, motivo: 'El servicio de clima todavía no está conectado.' };
      const c = await clima.zona(id_zona);
      return { disponible: true, id_zona, umbral_lluvia_mm_h: z.umbral_lluvia_mm_h ?? null, ...c };
    },
  },
  {
    nombre: 'preparar_aviso',
    descripcion: 'Prepara el BORRADOR de un aviso a la comunidad de una zona por WhatsApp, SMS o llamada de voz. No envía nada: el borrador queda pendiente de aprobación por una persona de Prevención.',
    parametros: {
      type: 'object',
      properties: {
        id_zona: { type: 'string', pattern: RE_ZONA, description: 'Zona a la que va el aviso' },
        canal: { type: 'string', enum: CANALES_AVISO, description: 'Canal del aviso' },
        mensaje: { type: 'string', maxLength: MAX_MENSAJE, description: 'Texto del aviso (opcional; si falta se usa la plantilla de la zona)' },
      },
      required: ['id_zona', 'canal'], additionalProperties: false,
    },
    roles: ['funcionario'],
    efecto: 'borrador',
    ejecutar({ id_zona, canal, mensaje }, { datos, ahora = Date.now }) {
      const z = zonaDe(datos, id_zona);
      if (!z) return { creado: false, motivo: `No existe la zona ${id_zona}` };
      const texto = (mensaje?.trim() || `AlertMe · Gestión del Riesgo: alerta por ${amenaza(z.tipo_amenaza)} en ${z.nombre_zona}. ` +
        'Siga las indicaciones de las autoridades y tenga lista su mochila de emergencia. Emergencias: 123.').slice(0, MAX_MENSAJE);
      return {
        creado: true,
        borrador: {
          id: randomUUID(), estado: 'borrador', requiere_aprobacion: true, enviado: false,
          id_zona, zona: z.nombre_zona, barrios: z.barrios, canal, mensaje: texto, creado_en: new Date(ahora()).toISOString(),
        },
      };
    },
  },
];

/** Resultado de buscarDireccion (server/api/ubicacion.js) para el chat: sin guardar nada, sin datos de viviendas. */
export function resultadoDireccion(r) {
  if (r.estado !== 'ubicada') {
    return { ubicada: false, estado: r.estado, mensaje: r.mensaje, direccion: r.direccion ?? null,
      opciones: [...(r.candidatos ?? []).map((c) => c.nombre), ...(r.lugares ?? []).map((l) => l.etiqueta)].slice(0, 5),
      tarjeta: { tipo: 'direccion', datos: { estado: r.estado, mensaje: r.mensaje, direccion: r.direccion ?? null, candidatos: r.candidatos ?? [], lugares: r.lugares ?? [] } } };
  }
  const e = r.evaluacion;
  const datos = {
    estado: 'ubicada', mensaje: r.mensaje, direccion: r.direccion ?? null, punto: r.punto,
    exposicion: e.exposicion, nivel: e.nivel, nivel_texto: e.nivel_texto, titulo: e.titulo, explicacion: e.explicacion,
    zona: e.zona, cauce_m: e.cauce_m, en_alerta: e.en_alerta, entorno: e.entorno ?? null, linea_emergencias: e.linea_emergencias,
  };
  return { ubicada: true, ...datos, accion: { tipo: 'punto', lon: r.punto.lon, lat: r.punto.lat, zoom: 17, etiqueta: r.punto.etiqueta }, tarjeta: { tipo: 'direccion', datos } };
}

const POR_NOMBRE = new Map(HERRAMIENTAS.map((h) => [h.nombre, h]));
export const herramienta = (nombre) => POR_NOMBRE.get(nombre);
export const disponibles = (rol, { motor = 'local' } = {}) =>
  HERRAMIENTAS.filter((h) => h.roles.includes(rol) && !(motor === 'fabric' && h.soloLocal));

// ---------- Validación (subconjunto de JSON Schema que usan las definiciones de arriba) ----------
export function validar(nombre, argumentos, rol, { motor = 'local' } = {}) {
  const h = herramienta(nombre);
  if (!h) return { ok: false, error: `No existe la herramienta ${nombre}` };
  if (!h.roles.includes(rol)) return { ok: false, error: `El rol ${rol} no puede usar ${nombre}` };
  if (motor === 'fabric' && h.soloLocal) return { ok: false, error: `${nombre} solo corre con el modelo local` };
  if (!argumentos || typeof argumentos !== 'object' || Array.isArray(argumentos)) return { ok: false, error: 'Los argumentos deben ser un objeto' };
  const { properties, required = [] } = h.parametros;
  for (const k of required) if (argumentos[k] == null || argumentos[k] === '') return { ok: false, error: `Falta ${k}` };
  const limpios = {};
  for (const [k, v] of Object.entries(argumentos)) {
    if (v == null || v === '') continue;
    const p = properties[k];
    if (!p) return { ok: false, error: `Argumento no permitido: ${k}` };
    if (v == null) continue;
    if (p.type === 'string' && typeof v !== 'string') return { ok: false, error: `${k} debe ser texto` };
    const s = String(v).trim();
    if (p.enum && !p.enum.includes(s)) return { ok: false, error: `${k} debe ser uno de: ${p.enum.join(', ')}` };
    if (p.pattern && !new RegExp(p.pattern).test(s)) return { ok: false, error: `${k} no tiene el formato esperado` };
    if (p.maxLength && s.length > p.maxLength) return { ok: false, error: `${k} pasa de ${p.maxLength} caracteres` };
    limpios[k] = s;
  }
  return { ok: true, llamada: { herramienta: nombre, argumentos: limpios } };
}

/** Ejecuta una llamada ya validada. ctx: { datos, rol, clima?, ahora? }. */
export async function ejecutar(llamada, ctx, { motor = 'local' } = {}) {
  const v = validar(llamada.herramienta, llamada.argumentos, ctx.rol, { motor });
  if (!v.ok) return { herramienta: llamada.herramienta, ok: false, error: v.error };
  const h = herramienta(v.llamada.herramienta);
  const resultado = await h.ejecutar(v.llamada.argumentos, ctx);
  return { herramienta: h.nombre, ok: true, efecto: h.efecto, soloLocal: !!h.soloLocal, argumentos: v.llamada.argumentos, resultado };
}

// ---------- QVAC Fabric: tools nativas ----------
/** Campos para el cuerpo de /v1/chat/completions: { tools, tool_choice }. Sin herramientas para el rol, {}. */
export function paraFabric(rol) {
  const hs = disponibles(rol, { motor: 'fabric' });
  if (!hs.length) return {};
  return {
    tools: hs.map((h) => ({ type: 'function', function: { name: h.nombre, description: h.descripcion, parameters: h.parametros } })),
    tool_choice: 'auto',
  };
}

/** Junta los trozos de `choices[0].delta.tool_calls` que llegan por SSE (vienen por índice y con argumentos partidos). */
export function acumularToolCalls(acum, trozos = []) {
  for (const t of trozos) {
    const i = t.index ?? acum.length;
    const a = (acum[i] ||= { id: null, nombre: '', argumentos: '' });
    if (t.id) a.id = t.id;
    if (t.function?.name) a.nombre += t.function.name;
    if (t.function?.arguments) a.argumentos += t.function.arguments;
  }
  return acum;
}

/** Valida las tool_calls de Fabric (acumuladas o del mensaje final { function: { name, arguments } }). */
export function interpretarFabric(calls, rol) {
  return (calls || []).map((c) => {
    const nombre = c.nombre ?? c.function?.name;
    const crudo = c.argumentos ?? c.function?.arguments ?? '{}';
    let args;
    try { args = typeof crudo === 'string' ? JSON.parse(crudo || '{}') : crudo; } catch { return { ok: false, id: c.id ?? null, error: `Argumentos inválidos para ${nombre}` }; }
    return { id: c.id ?? null, ...validar(nombre, args, rol, { motor: 'fabric' }) };
  });
}

// ---------- Modelo local: JSON estructurado ----------
const firma = (h) => Object.entries(h.parametros.properties)
  .map(([k, p]) => `${k}${h.parametros.required.includes(k) ? '' : '?'}: ${p.enum ? p.enum.join('|') : p.description || p.type}`).join(', ');

export function promptLocal(rol) {
  const hs = disponibles(rol, { motor: 'local' });
  return `Eres el agente de AlertMe. Decide si la pregunta del usuario necesita UNA de estas herramientas:
${hs.map((h) => `- ${h.nombre}(${firma(h)}): ${h.descripcion}`).join('\n')}
Responde SOLO con una línea JSON, sin texto antes ni después:
{"herramienta": "<nombre>", "argumentos": {…}}
Si ninguna sirve: {"herramienta": null}
Si piden abrir, mostrar o llevar a un panel, ventana o tablero, usa abrir_panel (con id_zona si nombran una zona).
Si piden el PDF, descargar o imprimir un plan, usa descargar_plan_pdf (con id_zona si nombran una zona).
Si dan una dirección (Calle, Carrera…) o un lugar, usa consultar_direccion con el texto tal cual. Si nombran un barrio, usa consultar_barrio.
Si piden ver una zona o un tipo de amenaza en el mapa, usa mostrar_en_mapa.
Si hablan de presupuesto o de cuánto alcanza un monto, usa simular_presupuesto con el monto tal cual. Si preguntan qué pasa si se aplica el plan, usa proyectar_plan.
Si piden organizar visitas, la ruta o la jornada, usa plan_visitas (visitas_dia si dicen cuántas por día).
Usa solo códigos que aparezcan en la pregunta (zonas como ZI-06, inmuebles como INM-00291). No inventes códigos.`;
}

/** Saca el primer objeto JSON de la respuesta del modelo local (tolera <think>, bloques ``` y texto alrededor). */
export function extraerJson(texto) {
  const t = String(texto || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/```(?:json)?/g, '');
  const ini = t.indexOf('{');
  if (ini < 0) return null;
  let prof = 0, enTexto = false, escape = false;
  for (let i = ini; i < t.length; i++) {
    const c = t[i];
    if (enTexto) { if (escape) escape = false; else if (c === '\\') escape = true; else if (c === '"') enTexto = false; continue; }
    if (c === '"') enTexto = true;
    else if (c === '{') prof++;
    else if (c === '}' && --prof === 0) { try { return JSON.parse(t.slice(ini, i + 1)); } catch { return null; } }
  }
  return null;
}

/** { ok: true, llamada | null } si el JSON es válido (null = sin herramienta); { ok: false, error } si no. */
export function interpretarLocal(texto, rol) {
  const j = extraerJson(texto);
  if (!j || typeof j !== 'object') return { ok: false, error: 'La respuesta no trae un JSON válido' };
  if (j.herramienta == null) return { ok: true, llamada: null };
  return validar(String(j.herramienta), j.argumentos ?? {}, rol, { motor: 'local' });
}

/**
 * Decide con el modelo local. `generar({ sistema, usuario, predict })` devuelve el texto (p. ej. qvac.generar con
 * remoto:false). Un reintento si el JSON no valida, con el error; si vuelve a fallar, sin herramienta.
 */
export async function decidirLocal(pregunta, rol, generar, { intentos = 2 } = {}) {
  const sistema = promptLocal(rol);
  let usuario = pregunta, ultimo;
  for (let i = 0; i < intentos; i++) {
    ultimo = interpretarLocal(await generar({ sistema, usuario, predict: 120 }), rol);
    if (ultimo.ok) return ultimo;
    usuario = `${pregunta}\n\n(Tu respuesta anterior no sirvió: ${ultimo.error}. Responde solo la línea JSON.)`;
  }
  return { ok: false, llamada: null, error: ultimo.error };
}
