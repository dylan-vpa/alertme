// Textos fijos para el funcionario de campo (checklist de visita) y la ciudadanía (nivel del barrio y qué hacer).
// Son reglas sin LLM: salen siempre igual y en milisegundos.
//
// El checklist es un SUPUESTO NUESTRO: una guía corta por tipo de amenaza armada con las variables del sample.
// No reproduce el formato oficial de inspección del SGC (2016); no se cita porque no lo verificamos.

import { amenazaTexto } from '../ia/corpus.js';

/** Nivel en lenguaje simple (rol público y textos del chat): crítico se dice «muy alto». */
export const NIVEL_SIMPLE = { critico: 'muy alto', alto: 'alto', medio: 'medio', bajo: 'bajo' };

const siNo = (v) => (v === true ? 'Sí' : v === false ? 'No' : 'Sin dato');
const m = (v) => (v === null || v === undefined || v === '' ? 'sin dato' : `${Math.round(Number(v))} m`);

/** Checklist de visita según la amenaza del inmueble, con el dato que hoy tiene el sistema. */
export function checklistVisita(x) {
  const comunes = [
    { tema: 'Grietas', pregunta: 'Busque grietas nuevas o que crecen en muros, vigas, columnas y piso.', dato: `Estado registrado: ${x.estado_estructural ?? 'sin dato'}` },
    { tema: 'Material', pregunta: 'Confirme el material de los muros y si hay partes improvisadas o recuperadas.', dato: `Material registrado: ${x.material_predominante ?? 'sin dato'}` },
  ];
  const porAmenaza = {
    inundacion: [
      { tema: 'Distancia al cauce', pregunta: 'Mida o estime la distancia al borde del cauce o arroyo y si la vivienda está más baja que la calle.', dato: `Registrada: ${m(x.distancia_cauce_m)} (ronda hídrica de referencia: 30 m)` },
      { tema: 'Drenaje', pregunta: 'Revise alcantarillado, desagües y si el agua de lluvia se represa frente a la casa.', dato: `Alcantarillado: ${siNo(x.tiene_alcantarillado)}` },
      { tema: 'Marcas de agua', pregunta: 'Pregunte por inundaciones anteriores y busque marcas de humedad o de nivel del agua en las paredes.', dato: x.eventos_previos != null ? `Eventos previos registrados: ${x.eventos_previos}` : 'Sin dato' },
    ],
    deslizamiento: [
      { tema: 'Muro de contención', pregunta: 'Verifique si hay muro de contención, su estado y si está inclinado, fisurado o sin drenaje.', dato: `Muro registrado: ${siNo(x.tiene_muro_contencion)}` },
      { tema: 'Pendiente y terreno', pregunta: 'Observe grietas en el terreno, escalones o hundimientos y árboles o postes inclinados.', dato: `Pendiente registrada: ${x.pendiente_terreno_pct ?? 'sin dato'} %` },
      { tema: 'Drenaje', pregunta: 'Revise por dónde corre el agua de lluvia y si hay fugas de tubería o aguas negras hacia la ladera.', dato: `Alcantarillado: ${siNo(x.tiene_alcantarillado)}` },
    ],
    incendio_forestal: [
      { tema: 'Vegetación', pregunta: 'Mida la distancia a la vegetación seca o al monte y si hay maleza o basura pegada a la vivienda.', dato: `Distancia registrada: ${m(x.distancia_vegetacion_m)}` },
      { tema: 'Materiales que arden', pregunta: 'Revise techos y muros de madera, plástico o cartón, y si hay quemas cerca.', dato: `Material registrado: ${x.material_predominante ?? 'sin dato'}` },
      { tema: 'Salida', pregunta: 'Confirme que hay una ruta de salida despejada y agua disponible.', dato: 'Se verifica en sitio' },
    ],
  };
  const items = [...(porAmenaza[x.tipo_amenaza] ?? []), ...comunes];
  items.push({ tema: 'Personas', pregunta: 'Confirme cuántas personas viven y si hay menores de 5 años, adultos mayores o personas con discapacidad (solo el número).', dato: `Registradas: ${x.num_personas ?? 'sin dato'} personas` });
  return {
    amenaza: amenazaTexto(x.tipo_amenaza),
    items,
    nota: 'Lista de verificación propuesta por el equipo (supuesto nuestro); no reemplaza el formato oficial de inspección.',
  };
}

/** Qué hacer antes y durante, por tipo de amenaza. Frases cortas, sin jerga. */
const CONSEJOS = {
  inundacion: {
    antes: [
      'Tenga lista una bolsa con documentos, linterna, agua y medicinas.',
      'Suba a lo alto los objetos de valor y aleje los cables del piso.',
      'No bote basura en arroyos ni canales.',
      'Acuerde con su familia un punto de encuentro en un lugar alto.',
    ],
    durante: [
      'No cruce arroyos ni calles inundadas, ni a pie ni en carro.',
      'Aléjese del cauce y suba a un lugar alto.',
      'Si el agua entra a la casa, corte la luz.',
      'Si necesita ayuda, llame al 123.',
    ],
  },
  deslizamiento: {
    antes: [
      'Revise si aparecen grietas nuevas en paredes, pisos o en el terreno.',
      'Lleve el agua de lluvia por canales; no la deje correr por la ladera.',
      'No corte árboles ni haga excavaciones en la loma.',
      'Tenga lista una bolsa con documentos, linterna, agua y medicinas.',
    ],
    durante: [
      'Si oye crujidos o ve grietas que crecen, salga de inmediato.',
      'Aléjese de la ladera hacia los lados, nunca hacia abajo.',
      'No regrese a la casa hasta que la revisen.',
      'Si necesita ayuda, llame al 123.',
    ],
  },
  incendio_forestal: {
    antes: [
      'Limpie la maleza seca y la basura alrededor de la casa.',
      'No haga quemas ni deje fogatas encendidas.',
      'Guarde agua y mantenga despejada la salida.',
    ],
    durante: [
      'Salga en dirección contraria al humo y al viento.',
      'Cúbrase la nariz y la boca con un trapo húmedo.',
      'Llame al 123 o a los bomberos (119).',
    ],
  },
};
export const consejosAmenaza = (tipo) => CONSEJOS[tipo] ?? CONSEJOS.inundacion;

/**
 * Nivel de riesgo del barrio en lenguaje simple, según la proporción de viviendas en riesgo alto o crítico
 * (supuesto nuestro): ≥ 50 % muy alto, ≥ 25 % alto, ≥ 10 % medio y si no, bajo.
 */
export function nivelBarrio(ag) {
  const p = ((ag.por_nivel.critico || 0) + (ag.por_nivel.alto || 0)) / (ag.inmuebles || 1);
  return p >= 0.5 ? 'muy alto' : p >= 0.25 ? 'alto' : p >= 0.1 ? 'medio' : 'bajo';
}
