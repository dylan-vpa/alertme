// Los 4 flujos por defecto. Describen lo que el sistema ya hace hoy; no agregan reglas nuevas:
//  - alerta-lluvia: server/api/alertas.js (alertasLluvia) + ZonaPlan.alerta_temprana (server/datos/plan.js).
//  - priorizacion-visitas: server/api/visitas.js (visitasPendientes) y la respuesta del chat «visitas».
//  - explicacion-vivienda: server/ia/tareas.js (explicar) y su plantilla de respaldo.
//  - aviso-hogares: server/api/alertas.js (simularNotificaciones): solo hogares con consentimiento (Ley 1581).
// Los textos de las plantillas son los mismos que ya usa el código, con variables en lugar de los valores.

const paso = (tipo, activo = true, config = {}) => ({ tipo, activo, config });

export const SEMILLAS = [
  {
    id: 'alerta-lluvia',
    nombre: 'Alerta por lluvia',
    descripcion: 'Cuando la lluvia de una estación llega al umbral de la zona, avisa al equipo para recorrer y visitar las viviendas en riesgo alto o crítico.',
    tipo: 'interno',
    activo: true,
    origen: 'Umbral por zona del plan (ZonaPlan.alerta_temprana, Decreto 1807 de 2014, art. 20) y GET /api/alertas/lluvia. La alerta no cambia el puntaje ni envía mensajes a los hogares.',
    disparador: { tipo: 'lluvia_observada', hora: null },
    condiciones: {
      umbral: { modo: 'por_zona', global_mm_h: null, por_zona: {} },
      probabilidad_min_pct: null,
      niveles: ['critico', 'alto'],
      amenazas: ['inundacion', 'deslizamiento'],
    },
    pasos: [
      paso('calcular_riesgo'),
      paso('filtrar_zonas'),
      paso('priorizar_viviendas', true, { orden: 'puntaje', motivos: [] }),
      paso('redactar', true, { usar_ia: false }),
      paso('aprobacion', false),
      paso('enviar'),
    ],
    destinatarios: { internos: ['prevencion', 'campo'], hogares: null },
    canales: ['app_interna'],
    plantillas: {
      app_interna: 'Alerta por lluvia en {zona} ({id_zona}): {lluvia_mm_h} mm/h, umbral {umbral_mm_h} mm/h. {accion}',
    },
  },
  {
    id: 'priorizacion-visitas',
    nombre: 'Priorización de visitas de campo',
    descripcion: 'Arma la lista de viviendas pendientes de visita técnica (sin visita o construidas en 2026), de mayor a menor puntaje de riesgo.',
    tipo: 'interno',
    activo: true,
    origen: 'GET /api/visitas/pendientes (server/api/visitas.js) y la respuesta «visitas» del chat.',
    disparador: { tipo: 'manual', hora: null },
    condiciones: {
      umbral: { modo: 'ninguno', global_mm_h: null, por_zona: {} },
      probabilidad_min_pct: null,
      niveles: ['critico', 'alto', 'medio', 'bajo'],
      amenazas: ['inundacion', 'deslizamiento', 'incendio_forestal'],
    },
    pasos: [
      paso('calcular_riesgo'),
      paso('filtrar_zonas'),
      paso('priorizar_viviendas', true, { orden: 'puntaje', motivos: ['sin_visita', 'construccion_2026'] }),
      paso('redactar', true, { usar_ia: false }),
      paso('enviar'),
    ],
    destinatarios: { internos: ['campo'], hogares: null },
    canales: ['app_interna'],
    plantillas: {
      app_interna: '{zona}: {viviendas} viviendas pendientes de visita técnica (sin visita o construidas en 2026). Empiece por {vivienda}, nivel {nivel}. Al terminar cada visita, toque «Registrar visita».',
    },
  },
  {
    id: 'explicacion-vivienda',
    nombre: 'Explicación de una vivienda',
    descripcion: 'Explica por qué una vivienda tiene su puntaje: factores que más aportan, medida recomendada y su efecto. La redacta el modelo local con las cifras del modelo de riesgo.',
    tipo: 'interno',
    activo: true,
    origen: 'POST /api/ia/explicar y la respuesta «inmueble» del chat (server/ia/tareas.js). Solo para Prevención (Ley 1581 de 2012).',
    disparador: { tipo: 'manual', hora: null },
    condiciones: {
      umbral: { modo: 'ninguno', global_mm_h: null, por_zona: {} },
      probabilidad_min_pct: null,
      niveles: ['critico', 'alto', 'medio', 'bajo'],
      amenazas: ['inundacion', 'deslizamiento', 'incendio_forestal'],
    },
    pasos: [
      paso('calcular_riesgo'),
      paso('redactar', true, { usar_ia: true }),
      paso('enviar'),
    ],
    destinatarios: { internos: ['prevencion'], hogares: null },
    canales: ['app_interna'],
    plantillas: {
      app_interna: 'La vivienda {vivienda} tiene {puntaje}/100 puntos, nivel {nivel}. Medida recomendada: {medida}.',
    },
  },
  {
    id: 'aviso-hogares',
    nombre: 'Aviso a hogares',
    descripcion: 'Prepara el mensaje para los hogares de las zonas en alerta que aceptaron notificaciones. Nada sale sin la aprobación de una persona de Prevención.',
    tipo: 'aviso_hogares',
    activo: true,
    origen: 'POST /api/notificaciones/simular (server/api/alertas.js): mensajes solo a hogares con acepta_notificaciones (Ley 1581 de 2012); el resto se cubre con la alerta general de la zona.',
    disparador: { tipo: 'lluvia_observada', hora: null },
    condiciones: {
      umbral: { modo: 'por_zona', global_mm_h: null, por_zona: {} },
      probabilidad_min_pct: null,
      niveles: ['critico', 'alto', 'medio', 'bajo'],
      amenazas: ['inundacion', 'deslizamiento'],
    },
    pasos: [
      paso('calcular_riesgo'),
      paso('filtrar_zonas'),
      paso('priorizar_viviendas', true, { orden: 'vulnerables_primero', motivos: [] }),
      paso('redactar', true, { usar_ia: false }),
      paso('aprobacion'),
      paso('enviar'),
    ],
    destinatarios: { internos: [], hogares: { solo_con_consentimiento: true } },
    canales: ['whatsapp', 'sms', 'llamada'],
    plantillas: {
      whatsapp: 'Gestión del Riesgo: su vivienda está en la zona "{zona}". Revise su ficha de preparación y tenga lista la mochila de emergencia. Línea de emergencias: {linea_emergencia}.',
      sms: 'Gestión del Riesgo: su vivienda está en la zona "{zona}". Revise su ficha de preparación y tenga lista la mochila de emergencia. Línea de emergencias: {linea_emergencia}.',
      llamada: 'Gestión del Riesgo: su vivienda está en la zona "{zona}". Revise su ficha de preparación y tenga lista la mochila de emergencia. Línea de emergencias: {linea_emergencia}.',
    },
  },
];

export const AJUSTES_POR_DEFECTO = {
  tono: 'formal',          // formal | cercano
  citar_fuentes: true,     // pedir al modelo que cite [1], [2] en el texto
  max_viviendas: 10,       // lo que ya mostraba el chat en «visitas»
};
