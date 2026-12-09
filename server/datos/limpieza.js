// Limpieza trazable del sample. Cada corrección deja:
//  - una alerta en el inmueble (alertas_calidad), y
//  - un conteo en el informe de calidad (indicadores.calidad_datos).
// No se inventan datos: los vacíos se conservan como null en la salida y el valor
// imputado solo se usa para el cálculo del riesgo (queda escrito en la alerta).

export const MATERIALES_PRECARIOS = new Set(['Materiales recuperados', 'Madera', 'Bahareque']);

const sinTildes = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const clave = (s) => sinTildes(String(s).trim()).toLowerCase().replace(/\s+/g, ' ');
const esMayusculas = (s) => s === s.toUpperCase() && s !== s.toLowerCase();

const numONull = (v) => (v === '' || v == null ? null : Number(v));
const bool = (v) => (v === '' || v == null ? null : String(v).toLowerCase() === 'true');

// Punto en polígono (ray casting) sobre [lon, lat].
function puntoEnPoligono([x, y], anillo) {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

/**
 * @param {object[]} filas  filas crudas de inmuebles.csv
 * @param {object} zonas    FeatureCollection de zonas_amenaza.geojson
 * @returns {{ inmuebles: object[], calidad: {regla:string, filas:number}[] }}
 */
export function limpiarInmuebles(filas, zonas, registro = []) {
  const calidad = [];
  const reg = (regla, n) => calidad.push({ regla, filas: n });
  const alertas = new Map(); // id -> string[]
  // Cada corrección queda en el registro (regla, registro, valor original, valor corregido, acción y motivo).
  const alerta = (id, t, d = {}) => {
    (alertas.get(id) ?? alertas.set(id, []).get(id)).push(t);
    registro.push({ tabla: 'inmuebles', id_registro: id, regla: d.regla ?? 'otra', campo: d.campo ?? null, valor_original: d.original ?? null, valor_corregido: d.corregido ?? null, accion: d.accion ?? 'marcado', motivo: t });
  };

  // 1. Duplicados: misma fila completa (y mismo id). Se conserva la primera aparición.
  const vistos = new Map();
  let duplicadosExactos = 0, idsRepetidosDistintos = 0;
  const unicas = [];
  for (const f of filas) {
    const firma = JSON.stringify(f);
    if (vistos.has(f.id_inmueble)) {
      if (vistos.get(f.id_inmueble) === firma) duplicadosExactos++;
      else idsRepetidosDistintos++;
      alerta(f.id_inmueble, 'registro duplicado en la fuente: se conservó una sola fila', { regla: 'duplicado', campo: 'fila', accion: 'excluido' });
      continue;
    }
    vistos.set(f.id_inmueble, firma);
    unicas.push({ ...f });
  }
  reg(`Filas duplicadas eliminadas (el README dice 5; ${filas.length} filas → ${unicas.length} inmuebles únicos)`, duplicadosExactos);
  if (idsRepetidosDistintos) reg('Id repetido con datos distintos (se conservó la primera fila)', idsRepetidosDistintos);

  // 2. Lat/lon invertidas: la zona de estudio está en lat ≈ 10,9 N y lon ≈ -74,8 W.
  let invertidas = 0;
  for (const f of unicas) {
    let lat = Number(f.latitud), lon = Number(f.longitud);
    if (Math.abs(lat) > 30 && Math.abs(lon) <= 30) {
      [lat, lon] = [lon, lat];
      invertidas++;
      alerta(f.id_inmueble, `coordenadas invertidas corregidas (venía lat ${f.latitud}, lon ${f.longitud})`, { regla: 'coordenadas_invertidas', campo: 'latitud,longitud', original: `${f.latitud}, ${f.longitud}`, corregido: `${lat}, ${lon}`, accion: 'corregido' });
    }
    f._lat = lat; f._lon = lon;
  }
  reg('Latitud y longitud invertidas, corregidas intercambiándolas (README: 3)', invertidas);

  // 3. Barrios en MAYÚSCULAS → se reemplazan por la escritura correcta más frecuente
  //    del mismo nombre (comparando sin tildes ni mayúsculas).
  const formas = new Map(); // clave -> Map(forma -> n)
  for (const f of unicas) {
    const k = clave(f.barrio);
    const m = formas.get(k) ?? formas.set(k, new Map()).get(k);
    m.set(f.barrio, (m.get(f.barrio) ?? 0) + 1);
  }
  const canonica = new Map();
  for (const [k, m] of formas) {
    const buenas = [...m].filter(([s]) => !esMayusculas(s)).sort((a, b) => b[1] - a[1]);
    canonica.set(k, (buenas[0] ?? [...m].sort((a, b) => b[1] - a[1])[0])[0]);
  }
  let barriosNorm = 0;
  for (const f of unicas) {
    const bien = canonica.get(clave(f.barrio));
    if (bien !== f.barrio) {
      alerta(f.id_inmueble, `barrio normalizado: "${f.barrio}" → "${bien}"`, { regla: 'barrio_mal_escrito', campo: 'barrio', original: f.barrio, corregido: bien, accion: 'corregido' });
      f.barrio = bien;
      barriosNorm++;
    }
  }
  reg('Barrios escritos en MAYÚSCULAS normalizados al nombre bien escrito más frecuente (README: 6)', barriosNorm);

  // 4. Vacíos en material_predominante: se imputa la moda del material entre los
  //    inmuebles con el mismo tipo de ocupación de la misma zona (formal → casi siempre
  //    Bloque/concreto; informal → materiales precarios). Es conservador porque usa el
  //    vecindario real, no el promedio de toda la ciudad.
  const moda = (arr) => {
    const m = new Map();
    for (const v of arr) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  let matVacios = 0;
  for (const f of unicas) {
    if (f.material_predominante) { f._material = f.material_predominante; continue; }
    const vecinos = unicas.filter((g) => g.material_predominante && g.id_zona === f.id_zona && g.tipo_ocupacion === f.tipo_ocupacion);
    const base = vecinos.length ? vecinos : unicas.filter((g) => g.material_predominante && g.tipo_ocupacion === f.tipo_ocupacion);
    f._material = moda(base.map((g) => g.material_predominante));
    matVacios++;
    alerta(f.id_inmueble, `material vacío: para el cálculo se asumió "${f._material}" (lo más común en viviendas ${f.tipo_ocupacion.toLowerCase()}es de la zona); confirmar en visita`, { regla: 'vacio_material', campo: 'material_predominante', original: null, corregido: f._material, accion: 'imputado' });
  }
  reg('material_predominante vacío: imputado con la moda de la zona y tipo de ocupación, marcado para visita (README: 15)', matVacios);

  // 5. Vacíos en estado_estructural: moda del mismo material, pero nunca mejor que
  //    "Regular" (no suponemos que una vivienda sin dato está en buen estado).
  const ordenEstado = { Bueno: 0, Regular: 1, Malo: 2 };
  let estVacios = 0;
  for (const f of unicas) {
    if (f.estado_estructural) { f._estado = f.estado_estructural; continue; }
    const m = moda(unicas.filter((g) => g.estado_estructural && (g.material_predominante || g._material) === f._material).map((g) => g.estado_estructural)) ?? 'Regular';
    f._estado = ordenEstado[m] >= ordenEstado.Regular ? m : 'Regular';
    estVacios++;
    alerta(f.id_inmueble, `estado estructural vacío: para el cálculo se asumió "${f._estado}" (conservador: nunca "Bueno" sin visita); confirmar en visita`, { regla: 'vacio_estado', campo: 'estado_estructural', original: null, corregido: f._estado, accion: 'imputado' });
  }
  reg('estado_estructural vacío: imputado con la moda del mismo material, sin bajar de "Regular", marcado para visita (README: 22)', estVacios);

  // 6. Construcciones de 2026 en zona de amenaza.
  let c2026 = 0, c2026SinVisita = 0, c2026Alta = 0;
  for (const f of unicas) {
    if (Number(f.anio_construccion_aprox) !== 2026) continue;
    c2026++;
    if (f.nivel_amenaza === 'alta') c2026Alta++;
    if (!f.fecha_ultima_visita) {
      c2026SinVisita++;
      alerta(f.id_inmueble, `construcción nueva (2026) en zona de amenaza ${f.nivel_amenaza} SIN visita técnica: priorizar visita y control de ocupación`, { regla: 'construccion_2026', campo: 'anio_construccion_aprox', original: 2026, accion: 'marcado' });
    } else {
      alerta(f.id_inmueble, `construcción nueva (2026) en zona de amenaza ${f.nivel_amenaza}: verificar legalidad y control de ocupación`, { regla: 'construccion_2026', campo: 'anio_construccion_aprox', original: 2026, accion: 'marcado' });
    }
  }
  reg('Construcciones nuevas de 2026 en zona de amenaza (README: 41)', c2026);
  reg('… de ellas sin visita técnica', c2026SinVisita);
  reg('… de ellas en amenaza alta', c2026Alta);

  // 7. Revisiones adicionales (no estaban en el README).
  const poligonos = new Map(); // id_zona -> anillos (alta y media)
  for (const ft of zonas.features) {
    if (ft.properties.elemento !== 'zona') continue;
    const l = poligonos.get(ft.properties.id_zona) ?? poligonos.set(ft.properties.id_zona, []).get(ft.properties.id_zona);
    l.push({ nivel: ft.properties.nivel_amenaza, anillo: ft.geometry.coordinates[0] });
  }
  let fuera = 0, sinVisita = 0, sinHogares = 0;
  for (const f of unicas) {
    const ps = poligonos.get(f.id_zona) ?? [];
    if (f.nivel_amenaza !== 'baja' && ps.length && !ps.some((p) => puntoEnPoligono([f._lon, f._lat], p.anillo))) {
      fuera++;
      alerta(f.id_inmueble, 'la ubicación cae fuera del polígono de su zona de amenaza: revisar georreferenciación', { regla: 'fuera_de_su_zona', campo: 'latitud,longitud', original: `${f._lat}, ${f._lon}`, accion: 'marcado' });
    }
    if (!f.fecha_ultima_visita) sinVisita++;
    if (Number(f.num_personas) === 0) sinHogares++;
  }
  reg('Inmuebles con amenaza alta/media cuya ubicación cae fuera del polígono de su zona (revisión adicional)', fuera);
  reg('Inmuebles sin ninguna visita técnica registrada', sinVisita);
  reg('Inmuebles sin hogares (uso comercial, 0 residentes): solo exposición de bienes', sinHogares);

  const inmuebles = unicas.map((f) => ({
    id_inmueble: f.id_inmueble,
    barrio: f.barrio,
    localidad: f.localidad,
    id_zona: f.id_zona,
    tipo_amenaza: f.tipo_amenaza,
    nivel_amenaza: f.nivel_amenaza,
    lat: f._lat,
    lon: f._lon,
    distancia_cauce_m: numONull(f.distancia_cauce_m),
    distancia_vegetacion_m: numONull(f.distancia_vegetacion_m),
    pendiente_terreno_pct: numONull(f.pendiente_terreno_pct),
    uso: f.uso,
    tipo_ocupacion: f.tipo_ocupacion,
    material_predominante: f.material_predominante || null,
    estado_estructural: f.estado_estructural || null,
    material_calculo: f._material,
    estado_calculo: f._estado,
    tiene_alcantarillado: bool(f.tiene_alcantarillado),
    tiene_muro_contencion: bool(f.tiene_muro_contencion),
    eventos_previos: Number(f.eventos_previos) || 0,
    anio_construccion_aprox: Number(f.anio_construccion_aprox) || 0,
    num_pisos: Number(f.num_pisos) || 1,
    fecha_ultima_visita: f.fecha_ultima_visita || null,
    num_hogares: Number(f.num_hogares) || 0,
    num_personas: Number(f.num_personas) || 0,
    menores_5: Number(f.menores_5) || 0,
    adultos_mayores: Number(f.adultos_mayores) || 0,
    personas_discapacidad: Number(f.personas_discapacidad) || 0,
    alertas_calidad: alertas.get(f.id_inmueble) ?? [],
  }));
  return { inmuebles, calidad };
}
