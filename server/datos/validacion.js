// Validación de datos en cada carga (todas las tablas). Complementa limpieza.js.
// Principio: nada se borra en silencio. Cada hallazgo queda en el registro con
// { tabla, id_registro, regla, campo, valor_original, valor_corregido, accion, motivo },
// donde accion es 'corregido' | 'imputado' | 'excluido' | 'marcado' (solo se avisa).
// Las reglas (rangos, categorías, caja del municipio) vienen de territorios/<id>.json → "validacion",
// así aplican igual en cualquier municipio.

export const REGLAS_POR_DEFECTO = {
  anio_min: 1900,
  personas_max_inmueble: 60,
  pendiente_max_pct: 100,
  categorias: {
    tipo_amenaza: ['inundacion', 'deslizamiento', 'incendio_forestal'],
    nivel_amenaza: ['alta', 'media', 'baja'],
    tipo_ocupacion: ['Formal', 'Informal'],
    material_predominante: ['Bloque/concreto', 'Madera', 'Materiales recuperados', 'Bahareque', 'Mixto'],
    estado_estructural: ['Bueno', 'Regular', 'Malo'],
  },
};

const sinTildes = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
const k = (s) => sinTildes(s).trim().toLowerCase().replace(/[\s_]+/g, ' ');
const fechaValida = (v, hoy) => !v || (/^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v)) && v.slice(0, 10) <= hoy);
const RANGO = { alta: 2, media: 1, baja: 0 };

/** Antes de limpiar inmuebles: categorías, rangos, fechas y coherencia de fechas. Modifica las filas. */
export function validarInmueblesCrudos(filas, reglas, registro, hoy) {
  const R = { ...REGLAS_POR_DEFECTO, ...reglas, categorias: { ...REGLAS_POR_DEFECTO.categorias, ...(reglas?.categorias ?? {}) } };
  const anioMax = Number(hoy.slice(0, 4));
  const anota = (f, regla, campo, original, corregido, accion, motivo) =>
    registro.push({ tabla: 'inmuebles', id_registro: f.id_inmueble, regla, campo, valor_original: original, valor_corregido: corregido, accion, motivo });

  for (const f of filas) {
    // Categorías escritas distinto (tildes, mayúsculas, espacios): se llevan a la forma oficial.
    for (const [campo, validas] of Object.entries(R.categorias)) {
      const v = f[campo];
      if (v === '' || v == null || validas.includes(v)) continue;
      const ok = validas.find((c) => k(c) === k(v));
      if (ok) { anota(f, 'categoria_mal_escrita', campo, v, ok, 'corregido', `"${v}" se normalizó a "${ok}"`); f[campo] = ok; }
      else { anota(f, 'categoria_desconocida', campo, v, null, 'marcado', `valor "${v}" no está en el catálogo: se trata como vacío`); f[campo] = ''; }
    }
    // Rangos imposibles.
    const num = (c) => (f[c] === '' || f[c] == null ? null : Number(f[c]));
    for (const c of ['num_personas', 'num_hogares', 'menores_5', 'adultos_mayores', 'personas_discapacidad', 'eventos_previos', 'distancia_cauce_m', 'distancia_vegetacion_m']) {
      const v = num(c);
      if (v !== null && (Number.isNaN(v) || v < 0)) { anota(f, 'valor_imposible', c, f[c], null, 'corregido', `${c} negativo o no numérico: se deja vacío`); f[c] = ''; }
    }
    if (num('num_personas') > R.personas_max_inmueble) anota(f, 'valor_atipico', 'num_personas', f.num_personas, null, 'marcado', `más de ${R.personas_max_inmueble} personas en un inmueble: verificar`);
    const pend = num('pendiente_terreno_pct');
    if (pend !== null && (pend < 0 || pend > R.pendiente_max_pct)) { anota(f, 'valor_imposible', 'pendiente_terreno_pct', f.pendiente_terreno_pct, null, 'corregido', 'pendiente fuera de 0–100 %: se deja vacía'); f.pendiente_terreno_pct = ''; }
    const anio = num('anio_construccion_aprox');
    if (anio !== null && (anio < R.anio_min || anio > anioMax)) { anota(f, 'anio_imposible', 'anio_construccion_aprox', f.anio_construccion_aprox, null, 'corregido', `año fuera de ${R.anio_min}–${anioMax}: se deja vacío`); f.anio_construccion_aprox = ''; }
    // Fechas inválidas o futuras.
    for (const c of ['fecha_ultima_visita', 'fecha_ultimo_evento']) {
      if (!fechaValida(f[c], hoy)) { anota(f, 'fecha_invalida', c, f[c], null, 'corregido', 'fecha inválida o futura: se deja vacía'); f[c] = ''; }
    }
    // Visita técnica anterior a la construcción: no evaluó la edificación actual → no vigente.
    if (f.fecha_ultima_visita && anio !== null && Number(f.fecha_ultima_visita.slice(0, 4)) < anio) {
      anota(f, 'visita_anterior_a_construccion', 'fecha_ultima_visita', f.fecha_ultima_visita, null, 'corregido',
        `la visita (${f.fecha_ultima_visita}) es anterior a la construcción (${anio}): no evaluó la edificación actual, se trata como sin visita vigente`);
      f.fecha_ultima_visita = '';
    }
    // Más personas vulnerables que personas: posible si una persona cuenta en dos grupos (adulto mayor con discapacidad).
    const vul = (num('menores_5') ?? 0) + (num('adultos_mayores') ?? 0) + (num('personas_discapacidad') ?? 0);
    if (num('num_personas') !== null && vul > num('num_personas')) anota(f, 'grupos_superpuestos', 'menores_5,adultos_mayores,personas_discapacidad', `${vul} en ${f.num_personas} personas`, null, 'marcado', 'hay más personas en grupos vulnerables que residentes: una persona puede estar en dos grupos; se conserva');
  }
}

/** Después de limpiar: ubicación dentro del municipio y nivel de amenaza declarado vs. polígono. Modifica los inmuebles. */
export function validarUbicacion(inmuebles, zonas, reglas, registro) {
  const caja = reglas?.caja_municipio; // [minLon, minLat, maxLon, maxLat]
  const pip = ([x, y], a) => { let d = false; for (let i = 0, j = a.length - 1; i < a.length; j = i++) { const [xi, yi] = a[i], [xj, yj] = a[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d; } return d; };
  const polis = zonas.features.filter((f) => f.properties.elemento === 'zona');
  const anota = (x, regla, campo, original, corregido, accion, motivo) => {
    registro.push({ tabla: 'inmuebles', id_registro: x.id_inmueble, regla, campo, valor_original: original, valor_corregido: corregido, accion, motivo });
    x.alertas_calidad.push(motivo);
  };
  for (const x of inmuebles) {
    if (caja && (x.lon < caja[0] || x.lat < caja[1] || x.lon > caja[2] || x.lat > caja[3])) {
      anota(x, 'fuera_del_municipio', 'latitud,longitud', `${x.lat}, ${x.lon}`, null, 'marcado', 'coordenadas fuera del municipio: revisar georreferenciación');
    }
    const propios = polis.filter((f) => f.properties.id_zona === x.id_zona);
    const enPoligono = propios.find((f) => f.properties.nivel_amenaza === 'alta' && pip([x.lon, x.lat], f.geometry.coordinates[0])) ? 'alta'
      : propios.find((f) => f.properties.nivel_amenaza === 'media' && pip([x.lon, x.lat], f.geometry.coordinates[0])) ? 'media' : null;
    // Prevención: si el polígono oficial de su zona dice más amenaza que el campo, manda el polígono.
    if (enPoligono && RANGO[enPoligono] > RANGO[x.nivel_amenaza]) {
      anota(x, 'nivel_amenaza_inconsistente', 'nivel_amenaza', x.nivel_amenaza, enPoligono, 'corregido',
        `el inmueble está dentro del polígono de amenaza ${enPoligono} pero el dato decía ${x.nivel_amenaza}: se usa ${enPoligono} (criterio de prevención)`);
      x.nivel_amenaza = enPoligono;
    } else if (enPoligono && RANGO[enPoligono] < RANGO[x.nivel_amenaza]) {
      anota(x, 'nivel_amenaza_inconsistente', 'nivel_amenaza', x.nivel_amenaza, null, 'marcado',
        `el dato dice amenaza ${x.nivel_amenaza} pero el punto cae en el polígono de amenaza ${enPoligono}: se conserva ${x.nivel_amenaza} (criterio de prevención) y se marca para visita`);
    }
    if (!enPoligono) {
      const otra = polis.find((f) => f.properties.id_zona !== x.id_zona && pip([x.lon, x.lat], f.geometry.coordinates[0]));
      if (otra) anota(x, 'en_otra_zona', 'id_zona', x.id_zona, null, 'marcado', `está fuera de su zona ${x.id_zona} y dentro de ${otra.properties.id_zona} (${otra.properties.tipo_amenaza}): posible amenaza múltiple, revisar`);
    }
  }
}

/** Hogares, eventos y lluvia: duplicados, huérfanos, rangos y fechas. Devuelve las tablas válidas. */
export function validarTablas({ inmuebles, hogares, eventos, estaciones, lluvia, zonas }, registro, hoy) {
  const ids = new Set(inmuebles.map((x) => x.id_inmueble));
  const idsZona = new Set(zonas.features.map((f) => f.properties.id_zona));
  const anota = (tabla, id, regla, campo, original, corregido, accion, motivo) => registro.push({ tabla, id_registro: id, regla, campo, valor_original: original, valor_corregido: corregido, accion, motivo });

  const vistosH = new Set();
  const hogaresOk = hogares.filter((h) => {
    if (vistosH.has(h.id_hogar)) { anota('hogares', h.id_hogar, 'duplicado', 'fila', null, null, 'excluido', 'hogar duplicado: se conservó la primera fila'); return false; }
    vistosH.add(h.id_hogar);
    if (!ids.has(h.id_inmueble)) { anota('hogares', h.id_hogar, 'id_huerfano', 'id_inmueble', h.id_inmueble, null, 'excluido', 'el hogar apunta a un inmueble que no existe'); return false; }
    if (!(Number(h.num_personas) > 0)) { anota('hogares', h.id_hogar, 'valor_imposible', 'num_personas', h.num_personas, null, 'excluido', 'hogar sin personas o con número inválido'); return false; }
    const vul = Number(h.menores_5) + Number(h.adultos_mayores) + Number(h.personas_discapacidad);
    if (vul > Number(h.num_personas)) anota('hogares', h.id_hogar, 'grupos_superpuestos', 'menores_5,adultos_mayores,personas_discapacidad', `${vul} en ${h.num_personas} personas`, null, 'marcado', 'más personas en grupos vulnerables que integrantes: una persona puede estar en dos grupos; se conserva');
    return true;
  });
  // Coherencia inmueble ↔ hogares.
  const porInm = new Map();
  for (const h of hogaresOk) { const a = porInm.get(h.id_inmueble) ?? porInm.set(h.id_inmueble, { n: 0, p: 0 }).get(h.id_inmueble); a.n++; a.p += Number(h.num_personas); }
  for (const x of inmuebles) {
    const a = porInm.get(x.id_inmueble);
    if (a && a.p !== x.num_personas) anota('inmuebles', x.id_inmueble, 'personas_no_cuadran', 'num_personas', x.num_personas, a.p, 'marcado', `el inmueble dice ${x.num_personas} personas y sus hogares suman ${a.p}`);
    if (!a && x.num_personas > 0) anota('inmuebles', x.id_inmueble, 'sin_hogares', 'hogares', null, null, 'marcado', 'tiene personas pero ningún hogar en hogares.csv: vulnerabilidad social parcial');
  }

  const vistosE = new Set();
  const eventosOk = eventos.filter((e) => {
    if (vistosE.has(e.id_evento)) { anota('eventos', e.id_evento, 'duplicado', 'fila', null, null, 'excluido', 'evento duplicado'); return false; }
    vistosE.add(e.id_evento);
    if (!idsZona.has(e.id_zona)) { anota('eventos', e.id_evento, 'id_huerfano', 'id_zona', e.id_zona, null, 'excluido', 'el evento apunta a una zona que no existe'); return false; }
    if (!fechaValida(e.fecha, hoy) || !e.fecha) { anota('eventos', e.id_evento, 'fecha_invalida', 'fecha', e.fecha, null, 'excluido', 'fecha inválida o futura'); return false; }
    for (const c of ['lluvia_mm_24h', 'viviendas_afectadas', 'viviendas_destruidas', 'personas_afectadas', 'personas_heridas']) {
      if (e[c] !== '' && Number(e[c]) < 0) { anota('eventos', e.id_evento, 'valor_imposible', c, e[c], null, 'corregido', `${c} negativo: se deja vacío`); e[c] = ''; }
    }
    return true;
  });

  const idsEst = new Set(estaciones.map((s) => s.id_estacion));
  const vistosL = new Set();
  const lluviaOk = lluvia.filter((l) => {
    const key = `${l.id_estacion}|${l.fecha_hora}`;
    if (vistosL.has(key)) { anota('lluvia', key, 'duplicado', 'fila', null, null, 'excluido', 'lectura repetida de la misma estación y hora'); return false; }
    vistosL.add(key);
    if (!idsEst.has(l.id_estacion)) { anota('lluvia', key, 'id_huerfano', 'id_estacion', l.id_estacion, null, 'excluido', 'estación que no existe'); return false; }
    if (l.lluvia_mm === '' || Number.isNaN(Number(l.lluvia_mm)) || Number(l.lluvia_mm) < 0) { anota('lluvia', key, 'valor_imposible', 'lluvia_mm', l.lluvia_mm, null, 'excluido', 'lluvia vacía, negativa o no numérica'); return false; }
    return true;
  });
  return { hogares: hogaresOk, eventos: eventosOk, lluvia: lluviaOk };
}

const NOMBRE_REGLA = {
  duplicado: 'Registros duplicados',
  coordenadas_invertidas: 'Latitud y longitud invertidas',
  barrio_mal_escrito: 'Barrios mal escritos (mayúsculas)',
  vacio_material: 'Material vacío (imputado)',
  vacio_estado: 'Estado estructural vacío (imputado)',
  construccion_2026: 'Construcciones nuevas de 2026 en zona de amenaza',
  fuera_de_su_zona: 'Ubicación fuera del polígono de su zona',
  en_otra_zona: 'Ubicado dentro de otra zona de amenaza',
  nivel_amenaza_inconsistente: 'Nivel de amenaza distinto al de su polígono',
  visita_anterior_a_construccion: 'Visita técnica anterior a la construcción',
  grupos_superpuestos: 'Más personas vulnerables que residentes (grupos superpuestos)',
  categoria_mal_escrita: 'Categorías mal escritas',
  categoria_desconocida: 'Categorías fuera del catálogo',
  valor_imposible: 'Valores imposibles (negativos o fuera de rango)',
  valor_atipico: 'Valores atípicos',
  anio_imposible: 'Año de construcción imposible',
  fecha_invalida: 'Fechas inválidas o futuras',
  id_huerfano: 'Registros que apuntan a un id que no existe',
  personas_no_cuadran: 'Personas del inmueble ≠ suma de sus hogares',
  sin_hogares: 'Inmuebles con personas y sin hogares',
  fuera_del_municipio: 'Coordenadas fuera del municipio',
};
// Reglas que afectan la confiabilidad del dato del inmueble (las demás son avisos operativos).
const BAJAN_CONFIANZA = new Set(['coordenadas_invertidas', 'vacio_material', 'vacio_estado', 'fuera_de_su_zona', 'nivel_amenaza_inconsistente', 'valor_imposible', 'anio_imposible', 'fecha_invalida', 'categoria_desconocida', 'personas_no_cuadran', 'sin_hogares', 'fuera_del_municipio', 'en_otra_zona']);

/** Resumen para la vista y el chat. */
export function resumenCalidad(registro, inmuebles, filasCrudas) {
  const porRegla = new Map();
  for (const r of registro) {
    const key = `${r.tabla}|${r.regla}`;
    const a = porRegla.get(key) ?? porRegla.set(key, { tabla: r.tabla, regla: r.regla, nombre: NOMBRE_REGLA[r.regla] ?? r.regla, registros: 0, corregidos: 0, imputados: 0, excluidos: 0, marcados: 0, ejemplo: r.motivo }).get(key);
    a.registros++;
    a[{ corregido: 'corregidos', imputado: 'imputados', excluido: 'excluidos', marcado: 'marcados' }[r.accion]]++;
  }
  const afectados = new Map();
  for (const r of registro) if (r.tabla === 'inmuebles' && BAJAN_CONFIANZA.has(r.regla)) afectados.set(r.id_registro, (afectados.get(r.id_registro) ?? 0) + 1);
  const zonas = new Map();
  for (const x of inmuebles) {
    const z = zonas.get(x.id_zona) ?? zonas.set(x.id_zona, { id_zona: x.id_zona, inmuebles: 0, con_hallazgos: 0 }).get(x.id_zona);
    z.inmuebles++;
    if (afectados.has(x.id_inmueble)) z.con_hallazgos++;
  }
  const confiabilidad = [...zonas.values()].map((z) => {
    const pct = Math.round((1000 * (z.inmuebles - z.con_hallazgos)) / z.inmuebles) / 10;
    return { ...z, confiable_pct: pct, nivel: pct >= 95 ? 'alta' : pct >= 85 ? 'media' : 'baja' };
  }).sort((a, b) => a.confiable_pct - b.confiable_pct);
  const tot = (acc) => registro.filter((r) => r.accion === acc).length;
  return {
    filas_leidas: filasCrudas,
    hallazgos: registro.length,
    corregidos: tot('corregido'),
    imputados: tot('imputado'),
    excluidos: tot('excluido'),
    marcados: tot('marcado'),
    inmuebles_con_hallazgos: afectados.size,
    por_regla: [...porRegla.values()].sort((a, b) => b.registros - a.registros),
    confiabilidad_por_zona: confiabilidad,
    nota: 'La validación corre en cada carga. Nada se borra en silencio: cada hallazgo queda en el registro con su valor original y su corrección. El modelo, el plan y los indicadores usan solo los datos validados.',
  };
}
