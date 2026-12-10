// Validación de datos en cada carga (todas las tablas). Complementa limpieza.js (imputaciones).
// Principio: nada se borra en silencio. Cada hallazgo queda en el registro con
// { tabla, id_registro, regla, campo, valor_original, valor_corregido, accion, motivo },
// donde accion es 'corregido' | 'imputado' | 'excluido' | 'marcado' (solo se avisa).
//
// Las reglas son configuración, no código del municipio: las columnas son las del contrato
// (iguales en cualquier municipio) y territorios/<id>.json → "validacion" ajusta la caja del
// municipio, la fecha de corte, los catálogos y los rangos de cada tabla (ver reglasDe()).

// ------------------------------------------------------------------ reglas por defecto
// Catálogo 'zonas.barrios' / 'zonas.localidad': se arma con las propiedades del GeoJSON de zonas.
export const TABLAS_POR_DEFECTO = {
  inmuebles: {
    llave: 'id_inmueble',
    coordenadas: ['latitud', 'longitud'],
    coordenadas_fuera: 'excluir', // sin ubicación confiable no hay mapa, polígono ni propagación
    obligatorios: ['id_inmueble', 'id_zona', 'tipo_amenaza', 'nivel_amenaza', 'latitud', 'longitud'],
    referencias: { id_zona: 'zonas' },
    heredar_de_zona: ['tipo_amenaza', 'localidad'],
    catalogos: {
      tipo_amenaza: ['inundacion', 'deslizamiento', 'incendio_forestal'],
      nivel_amenaza: ['alta', 'media', 'baja'],
      uso: ['Residencial', 'Mixto', 'Comercial'],
      tipo_ocupacion: ['Formal', 'Informal'],
      material_predominante: ['Bloque/concreto', 'Madera', 'Materiales recuperados', 'Bahareque', 'Mixto'],
      estado_estructural: ['Bueno', 'Regular', 'Malo'],
      barrio: 'zonas.barrios',
      localidad: 'zonas.localidad',
    },
    booleanos: ['tiene_alcantarillado', 'tiene_muro_contencion'],
    rangos: {
      distancia_cauce_m: [0, 5000], distancia_vegetacion_m: [0, 5000], pendiente_terreno_pct: [0, 100],
      estrato: [1, 6], num_pisos: [1, 30], anio_construccion_aprox: ['anio_min', 'corte'], area_construida_m2: [5, 10000],
      eventos_previos: [0, 100], num_hogares: [0, 50], num_personas: [0, 200], menores_5: [0, 200],
      adultos_mayores: [0, 200], personas_discapacidad: [0, 200], avaluo_catastral_cop: [1, 1e11],
    },
    fechas: ['fecha_ultimo_evento', 'fecha_ultima_visita'],
  },
  hogares: {
    llave: 'id_hogar',
    obligatorios: ['id_hogar', 'id_inmueble', 'num_personas'],
    referencias: { id_inmueble: 'inmuebles' },
    catalogos: {
      jefe_hogar_sexo: ['F', 'M'],
      jefe_hogar_rango_edad: ['18-28', '29-45', '46-60', '60+'],
      grupo_sisben: ['A', 'B', 'C', 'D', 'Sin encuesta'],
      tenencia: ['Propia', 'Arriendo', 'Posesión sin título', 'Familiar/cedida'],
      canal_contacto_preferido: ['WhatsApp', 'Llamada', 'SMS', 'Visita presencial'],
    },
    booleanos: ['acepta_notificaciones'],
    rangos: { num_personas: [1, 30], menores_5: [0, 30], adultos_mayores: [0, 30], personas_discapacidad: [0, 30] },
  },
  eventos: {
    llave: 'id_evento',
    coordenadas: ['latitud', 'longitud'],
    coordenadas_fuera: 'marcar', // el evento cuenta para su zona aunque el punto esté mal
    obligatorios: ['id_evento', 'fecha', 'id_zona'],
    referencias: { id_zona: 'zonas' },
    catalogos: {
      tipo_evento: ['Inundación', 'Deslizamiento', 'Agrietamiento de viviendas', 'Caída de muro', 'Arrastre por corriente', 'Incendio de cobertura vegetal', 'Encharcamiento', 'Incendio que alcanzó viviendas'],
      barrio: 'zonas.barrios',
    },
    rangos: { lluvia_mm_24h: [0, 1000], viviendas_afectadas: [0, 1e5], viviendas_destruidas: [0, 1e5], personas_afectadas: [0, 1e6], personas_heridas: [0, 1e5] },
    fechas: ['fecha'],
  },
  estaciones: {
    llave: 'id_estacion',
    coordenadas: ['latitud', 'longitud'],
    coordenadas_fuera: 'marcar',
    obligatorios: ['id_estacion', 'zonas_cubiertas'],
    listas: { zonas_cubiertas: 'zonas' },
  },
  lluvia: {
    llave: ['id_estacion', 'fecha_hora'],
    obligatorios: ['id_estacion', 'fecha_hora', 'lluvia_mm'],
    referencias: { id_estacion: 'estaciones' },
    rangos: { lluvia_mm: [0, 300] },
    fechas: ['fecha_hora'],
  },
  costos: {
    llave: 'intervencion',
    obligatorios: ['intervencion', 'unidad', 'costo_referencia_cop'],
    rangos: { costo_referencia_cop: [1, 1e12] },
  },
};

export const REGLAS_POR_DEFECTO = {
  anio_min: 1900,
  personas_max_inmueble: 60,
  margen_caja_km: 2, // si no hay caja_municipio: caja de las zonas + este margen
  nivel_vs_poligono: 'maximo', // 'maximo' (prevención: manda el más alto) | 'marcar'
  tablas: TABLAS_POR_DEFECTO,
};

/** Une las reglas del territorio (terr.validacion) con las de por defecto. Compatible con la forma anterior (categorias, pendiente_max_pct). */
export function reglasDe(v = {}) {
  const R = { ...REGLAS_POR_DEFECTO, ...v, tablas: {} };
  for (const [t, base] of Object.entries(TABLAS_POR_DEFECTO)) {
    const o = v.tablas?.[t] ?? {};
    R.tablas[t] = { ...base, ...o, catalogos: { ...base.catalogos, ...(o.catalogos ?? {}) }, rangos: { ...base.rangos, ...(o.rangos ?? {}) } };
  }
  if (v.categorias) Object.assign(R.tablas.inmuebles.catalogos, v.categorias);
  if (v.pendiente_max_pct != null) R.tablas.inmuebles.rangos.pendiente_terreno_pct = [0, v.pendiente_max_pct];
  return R;
}

// ------------------------------------------------------------------ utilidades
const sinTildes = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');
export const claveTexto = (s) => sinTildes(s).trim().toLowerCase().replace(/[\s_]+/g, ' ');
const vacio = (v) => v === '' || v == null;
const RANGO = { alta: 2, media: 1, baja: 0 };

/** Fecha local AAAA-MM-DD (Colombia es UTC−5: toISOString daría mañana después de las 7 p. m.). */
export function hoyLocal(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Lee una fecha. Devuelve { iso } si es válida (AAAA-MM-DD[ HH:mm[:ss]] o DD/MM/AAAA), { error } si no. */
export function leerFecha(v) {
  const s = String(v).trim();
  let a, m, d, resto = '';
  let r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})((?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?)$/);
  if (r) [, a, m, d, resto] = r;
  else if ((r = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/))) [, d, m, a] = r; // convención colombiana: día/mes/año
  else return { error: 'formato no reconocido' };
  const [A, M, D] = [Number(a), Number(m), Number(d)];
  const f = new Date(Date.UTC(A, M - 1, D));
  if (f.getUTCFullYear() !== A || f.getUTCMonth() !== M - 1 || f.getUTCDate() !== D) return { error: 'la fecha no existe' };
  const iso = `${a}-${String(M).padStart(2, '0')}-${String(D).padStart(2, '0')}${resto ? resto.replace('T', ' ') : ''}`;
  return { iso, dia: iso.slice(0, 10) };
}

/** Número con coma decimal o espacios. { n } o { error }. */
export function leerNumero(v) {
  const s = String(v).trim().replace(/\s/g, '');
  const t = /^-?\d+,\d+$/.test(s) ? s.replace(',', '.') : s;
  const n = Number(t);
  return t === '' || Number.isNaN(n) ? { error: true } : { n, reescrito: t !== String(v) };
}

const BOOL = { true: 'True', verdadero: 'True', si: 'True', s: 'True', '1': 'True', yes: 'True', false: 'False', falso: 'False', no: 'False', n: 'False', '0': 'False' };

// Web Mercator (EPSG:3857) → WGS84. Es el otro sistema más común en exportaciones de mapas web.
const R_TIERRA = 6378137;
const desde3857 = (x, y) => [(x / R_TIERRA) * (180 / Math.PI), (2 * Math.atan(Math.exp(y / R_TIERRA)) - Math.PI / 2) * (180 / Math.PI)];

/** Caja [minLon, minLat, maxLon, maxLat]: la del territorio o la de las zonas + margen. */
export function cajaDe(reglas, zonas) {
  if (Array.isArray(reglas.caja_municipio) && reglas.caja_municipio.length === 4) return reglas.caja_municipio;
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const rec = (c) => { if (typeof c[0] === 'number') { b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]); b[2] = Math.max(b[2], c[0]); b[3] = Math.max(b[3], c[1]); } else c.forEach(rec); };
  for (const f of zonas?.features ?? []) if (f.geometry?.coordinates) rec(f.geometry.coordinates);
  if (!Number.isFinite(b[0])) return null;
  const m = (reglas.margen_caja_km ?? 2) / 111;
  return [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
}
const enCaja = (c, lon, lat) => lon >= c[0] && lon <= c[2] && lat >= c[1] && lat <= c[3];

/**
 * Coordenadas: invertidas, otro sistema de referencia (EPSG:3857) o fuera del municipio.
 * Devuelve null si el punto es válido o quedó corregido; 'excluir' si hay que sacar la fila.
 */
export function validarCoordenada(f, [cLat, cLon], caja, accionFuera, anota) {
  const la = leerNumero(f[cLat]), lo = leerNumero(f[cLon]);
  if (la.error || lo.error) return 'nulo';
  let lat = la.n, lon = lo.n;
  if (la.reescrito) f[cLat] = String(lat);
  if (lo.reescrito) f[cLon] = String(lon);
  if (!caja || enCaja(caja, lon, lat)) return null;
  const orig = `${f[cLat]}, ${f[cLon]}`;
  const fijar = (nlat, nlon, regla, motivo) => {
    f[cLat] = String(+nlat.toFixed(6)); f[cLon] = String(+nlon.toFixed(6));
    anota(regla, `${cLat},${cLon}`, orig, `${f[cLat]}, ${f[cLon]}`, 'corregido', motivo);
    return null;
  };
  if (enCaja(caja, lat, lon)) return fijar(lon, lat, 'coordenadas_invertidas', `latitud y longitud invertidas (venía lat ${orig.replace(', ', ', lon ')}): se intercambiaron`);
  if (Math.abs(lat) > 180 || Math.abs(lon) > 180) {
    for (const [x, y] of [[lon, lat], [lat, lon]]) {
      const [glon, glat] = desde3857(x, y);
      if (enCaja(caja, glon, glat)) return fijar(glat, glon, 'otro_sistema_referencia', `coordenadas en metros (Web Mercator, EPSG:3857): se convirtieron a WGS84`);
    }
    anota('otro_sistema_referencia', `${cLat},${cLon}`, orig, null, accionFuera === 'excluir' ? 'excluido' : 'marcado',
      'coordenadas en un sistema de referencia no reconocido (no son grados WGS84 ni Web Mercator)' + (accionFuera === 'excluir' ? ': no se puede ubicar, se excluye' : ''));
    return accionFuera === 'excluir' ? 'excluir' : null;
  }
  anota('fuera_del_municipio', `${cLat},${cLon}`, orig, null, accionFuera === 'excluir' ? 'excluido' : 'marcado',
    'coordenadas fuera del municipio' + (accionFuera === 'excluir' ? ': no se puede ubicar en el territorio, se excluye' : ': revisar georreferenciación'));
  return accionFuera === 'excluir' ? 'excluir' : null;
}

/** Catálogos que salen de las zonas (barrios y localidades). */
export function catalogosDeZonas(zonas) {
  const barrios = new Set(), localidades = new Set(), ids = new Set();
  for (const f of zonas?.features ?? []) {
    const p = f.properties ?? {};
    if (p.id_zona) ids.add(p.id_zona);
    if (p.localidad) localidades.add(p.localidad);
    for (const b of String(p.barrios ?? '').split(',')) if (b.trim()) barrios.add(b.trim());
  }
  return { 'zonas.barrios': [...barrios], 'zonas.localidad': [...localidades], ids };
}

// ------------------------------------------------------------------ motor genérico por tabla
/**
 * Valida una tabla con su especificación. Orden: duplicados → espacios en llaves → catálogos →
 * booleanos → números y rangos → fechas → campos clave vacíos → coordenadas → referencias → listas.
 * @param ctx { registro, hoy, caja, reglas, refs: { zonas:Set, inmuebles:Set, estaciones:Set }, catZonas }
 * @returns filas válidas (copias; las filas crudas no se tocan)
 */
export function validarTabla(tabla, filas, spec, ctx) {
  const { registro, hoy, caja } = ctx;
  const idDe = (f) => (Array.isArray(spec.llave) ? spec.llave.map((k) => f[k]).join('|') : f[spec.llave]);
  const vistos = new Map();
  const out = [];
  const anioCorte = Number(hoy.slice(0, 4));
  const limite = (v) => (v === 'corte' ? anioCorte : v === 'anio_min' ? ctx.reglas.anio_min : v);

  const obligatorio = new Set(spec.obligatorios ?? []);
  for (const cruda of filas) {
    const f = { ...cruda };
    const id = idDe(f);
    const anota = (regla, campo, original, corregido, accion, motivo) =>
      registro.push({ tabla, id_registro: id, regla, campo, valor_original: original ?? null, valor_corregido: corregido ?? null, accion, motivo });
    // Valor inválido: si el campo es clave, el registro se excluye; si no, el campo queda vacío.
    const invalida = (regla, campo, v, motivo, accion = 'corregido') => {
      if (obligatorio.has(campo)) { anota(regla, campo, v, null, 'excluido', `${motivo}; es un campo clave: se excluye el registro`); return true; }
      anota(regla, campo, v, null, accion, `${motivo}: se deja vacío`); f[campo] = ''; return false;
    };
    if (procesar()) out.push(f);

    function procesar() {
      // 1. Duplicados por llave.
      const firma = JSON.stringify(cruda);
      if (spec.llave && !vacio(id) && vistos.has(id)) {
        if (vistos.get(id) === firma) anota('duplicado', 'fila', null, null, 'excluido', 'fila idéntica repetida en la fuente: se conservó la primera');
        else anota('llave_repetida', [spec.llave].flat().join(','), id, null, 'excluido', 'mismo identificador con datos distintos: se conservó la primera fila');
        return false;
      }
      if (spec.llave && !vacio(id)) vistos.set(id, firma);
      // 2. Espacios sobrantes en llaves y referencias (romperían los cruces).
      for (const c of [...[spec.llave].flat(), ...Object.keys(spec.referencias ?? {})].filter(Boolean)) {
        if (typeof f[c] === 'string' && f[c] !== f[c].trim()) { anota('espacios_sobrantes', c, f[c], f[c].trim(), 'corregido', 'espacios al inicio o al final del identificador'); f[c] = f[c].trim(); }
      }
      // 3. Catálogos (tildes, mayúsculas, espacios).
      for (const [campo, cat] of Object.entries(spec.catalogos ?? {})) {
        const v = f[campo];
        if (vacio(v)) continue;
        const validas = typeof cat === 'string' ? ctx.catZonas?.[cat] : cat;
        if (!validas?.length || validas.includes(v)) continue;
        const bien = validas.find((c) => claveTexto(c) === claveTexto(v));
        if (bien) { anota(campo === 'barrio' ? 'barrio_mal_escrito' : 'categoria_mal_escrita', campo, v, bien, 'corregido', `"${v}" se normalizó a "${bien}"`); f[campo] = bien; }
        else if (typeof cat === 'string') anota('categoria_desconocida', campo, v, null, 'marcado', `"${v}" no aparece en el catálogo de las zonas: se conserva y se marca`);
        else if (invalida('categoria_desconocida', campo, v, `"${v}" no está en el catálogo (${validas.join(', ')})`, 'marcado')) return false;
      }
      // 4. Booleanos.
      for (const campo of spec.booleanos ?? []) {
        const v = f[campo];
        if (vacio(v) || v === 'True' || v === 'False') continue;
        const b = BOOL[claveTexto(v)];
        if (b) { anota('categoria_mal_escrita', campo, v, b, 'corregido', `"${v}" se normalizó a "${b}"`); f[campo] = b; }
        else if (invalida('categoria_desconocida', campo, v, `"${v}" no es sí/no`, 'marcado')) return false;
      }
      // 5. Números y rangos.
      for (const [campo, [min, max]] of Object.entries(spec.rangos ?? {})) {
        const v = f[campo];
        if (vacio(v)) continue;
        const r = leerNumero(v);
        const lo = limite(min), hi = limite(max);
        const regla = campo.startsWith('anio') ? 'anio_imposible' : 'valor_imposible';
        if (r.error) { if (invalida(regla, campo, v, `${campo} no es un número`)) return false; continue; }
        if (r.n < lo || r.n > hi) { if (invalida(regla, campo, v, `${campo} = ${v} está fuera del rango posible (${lo}–${hi})`)) return false; continue; }
        if (r.reescrito) { anota('numero_mal_escrito', campo, v, String(r.n), 'corregido', `número con coma decimal o espacios: ${v} → ${r.n}`); f[campo] = String(r.n); }
      }
      // 6. Fechas inválidas o futuras.
      for (const campo of spec.fechas ?? []) {
        const v = f[campo];
        if (vacio(v)) continue;
        const r = leerFecha(v);
        if (r.error) { if (invalida('fecha_invalida', campo, v, `fecha inválida (${r.error})`)) return false; continue; }
        if (r.dia > hoy) { if (invalida('fecha_invalida', campo, v, `fecha futura (posterior a la fecha de corte ${hoy})`)) return false; continue; }
        if (r.iso !== v) { anota('fecha_formato', campo, v, r.iso, 'corregido', `fecha en otro formato: ${v} → ${r.iso}`); f[campo] = r.iso; }
      }
      // 7. Campos clave vacíos.
      for (const c of obligatorio) {
        if (vacio(f[c])) { anota('campo_clave_vacio', c, null, null, 'excluido', `campo clave "${c}" vacío: sin él el registro no se puede usar`); return false; }
      }
      // 8. Coordenadas.
      if (spec.coordenadas) {
        const [cLat, cLon] = spec.coordenadas;
        const res = validarCoordenada(f, spec.coordenadas, caja, spec.coordenadas_fuera, anota);
        if (res === 'excluir') return false;
        if (res === 'nulo' && !(vacio(f[cLat]) && vacio(f[cLon]))) {
          const orig = `${f[cLat]}, ${f[cLon]}`;
          if (spec.coordenadas_fuera === 'excluir' || obligatorio.has(cLat)) { anota('valor_imposible', `${cLat},${cLon}`, orig, null, 'excluido', 'coordenadas no numéricas: no se puede ubicar, se excluye'); return false; }
          anota('valor_imposible', `${cLat},${cLon}`, orig, null, 'corregido', 'coordenadas no numéricas: se dejan vacías'); f[cLat] = ''; f[cLon] = '';
        }
      }
      // 9. Referencias (ids huérfanos).
      for (const [c, destino] of Object.entries(spec.referencias ?? {})) {
        const set = ctx.refs?.[destino];
        if (set && !set.has(f[c])) { anota('id_huerfano', c, f[c], null, 'excluido', `${c} = ${f[c]} no existe en ${destino}${ctx.excluidos?.[destino]?.has(f[c]) ? ' (ese registro fue excluido)' : ''}`); return false; }
      }
      // 10. Listas de ids (p. ej. zonas_cubiertas de una estación).
      for (const [c, destino] of Object.entries(spec.listas ?? {})) {
        const set = ctx.refs?.[destino];
        if (!set) continue;
        const ids = String(f[c]).split(',').map((s) => s.trim()).filter(Boolean);
        const malos = ids.filter((x) => !set.has(x));
        if (malos.length) { const buenos = ids.filter((x) => set.has(x)).join(', '); anota('id_huerfano', c, f[c], buenos, 'corregido', `se quitaron ids que no existen en ${destino}: ${malos.join(', ')}`); f[c] = buenos; }
      }
      return true;
    }
  }
  return out;
}

// ------------------------------------------------------------------ reglas propias de cada tabla
/** Inmuebles (después del motor): coherencia con la zona, fechas incoherentes y grupos superpuestos. */
export function validarInmuebles(filas, zonas, reglas, registro) {
  const props = new Map();
  for (const ft of zonas.features) if (ft.properties?.id_zona && !props.has(ft.properties.id_zona)) props.set(ft.properties.id_zona, ft.properties);
  const spec = reglas.tablas.inmuebles;
  for (const f of filas) {
    const anota = (regla, campo, original, corregido, accion, motivo) => registro.push({ tabla: 'inmuebles', id_registro: f.id_inmueble, regla, campo, valor_original: original ?? null, valor_corregido: corregido ?? null, accion, motivo });
    const num = (c) => (vacio(f[c]) ? null : Number(f[c]));
    // Coherencia con la zona declarada: tipo de amenaza y localidad salen de la zona.
    const z = props.get(f.id_zona);
    // Una zona propuesta (server/datos/casos.js) sale de las mismas viviendas: no les corrige nada.
    for (const c of z?.propuesta ? [] : spec.heredar_de_zona ?? []) {
      if (z?.[c] && f[c] !== z[c]) { anota('inconsistente_con_zona', c, f[c], z[c], 'corregido', `${c} "${f[c]}" no coincide con su zona ${f.id_zona} ("${z[c]}"): se usa el de la zona`); f[c] = z[c]; }
    }
    if (num('num_personas') > reglas.personas_max_inmueble) anota('valor_atipico', 'num_personas', f.num_personas, null, 'marcado', `más de ${reglas.personas_max_inmueble} personas en un inmueble: verificar`);
    // Visita técnica anterior a la construcción: no evaluó la edificación actual → no vigente.
    const anio = num('anio_construccion_aprox');
    if (f.fecha_ultima_visita && anio !== null && Number(f.fecha_ultima_visita.slice(0, 4)) < anio) {
      anota('visita_anterior_a_construccion', 'fecha_ultima_visita', f.fecha_ultima_visita, null, 'corregido',
        `la visita (${f.fecha_ultima_visita}) es anterior a la construcción (${anio}): no evaluó la edificación actual, se trata como sin visita vigente`);
      f.fecha_ultima_visita = '';
    }
    // Vulnerables por grupo: cada grupo ≤ personas; menores y mayores no se solapan.
    const p = num('num_personas');
    if (p !== null) {
      for (const c of ['menores_5', 'adultos_mayores', 'personas_discapacidad']) {
        if (num(c) > p) anota('valor_imposible', c, f[c], null, 'marcado', `${c} (${f[c]}) es mayor que las personas del inmueble (${p})`);
      }
      const vul = (num('menores_5') ?? 0) + (num('adultos_mayores') ?? 0) + (num('personas_discapacidad') ?? 0);
      if (vul > p && (num('menores_5') ?? 0) + (num('adultos_mayores') ?? 0) <= p)
        anota('grupos_superpuestos', 'menores_5,adultos_mayores,personas_discapacidad', `${vul} en ${p} personas`, null, 'marcado', 'hay más personas en grupos vulnerables que residentes: una persona puede estar en dos grupos; se conserva');
    }
  }
  return filas;
}

/** Después de limpiar: nivel de amenaza declarado vs. polígono y punto fuera de su zona. Modifica los inmuebles. */
export function validarUbicacion(inmuebles, zonas, reglas, registro) {
  const pip = ([x, y], a) => { let d = false; for (let i = 0, j = a.length - 1; i < a.length; j = i++) { const [xi, yi] = a[i], [xj, yj] = a[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d; } return d; };
  const polis = zonas.features.filter((f) => f.properties.elemento === 'zona' && f.geometry?.type === 'Polygon');
  const anota = (x, regla, campo, original, corregido, accion, motivo) => {
    registro.push({ tabla: 'inmuebles', id_registro: x.id_inmueble, regla, campo, valor_original: original ?? null, valor_corregido: corregido ?? null, accion, motivo });
    x.alertas_calidad.push(motivo);
  };
  for (const x of inmuebles) {
    const propios = polis.filter((f) => f.properties.id_zona === x.id_zona);
    // Zona propuesta: su contorno se dibujó alrededor de estas viviendas y no es un polígono de amenaza.
    if (propios.some((f) => f.properties.propuesta)) continue;
    const dentro = (nivel) => propios.some((f) => f.properties.nivel_amenaza === nivel && pip([x.lon, x.lat], f.geometry.coordinates[0]));
    const enPoligono = dentro('alta') ? 'alta' : dentro('media') ? 'media' : null;
    // Prevención: si el polígono de su zona dice más amenaza que el campo, manda el polígono.
    if (enPoligono && RANGO[enPoligono] > RANGO[x.nivel_amenaza]) {
      if (reglas.nivel_vs_poligono === 'marcar') anota(x, 'nivel_amenaza_inconsistente', 'nivel_amenaza', x.nivel_amenaza, null, 'marcado', `el inmueble está dentro del polígono de amenaza ${enPoligono} pero el dato dice ${x.nivel_amenaza}: revisar`);
      else {
        anota(x, 'nivel_amenaza_inconsistente', 'nivel_amenaza', x.nivel_amenaza, enPoligono, 'corregido',
          `el inmueble está dentro del polígono de amenaza ${enPoligono} pero el dato decía ${x.nivel_amenaza}: se usa ${enPoligono} (criterio de prevención)`);
        x.nivel_amenaza = enPoligono;
      }
    } else if (enPoligono && RANGO[enPoligono] < RANGO[x.nivel_amenaza]) {
      anota(x, 'nivel_amenaza_inconsistente', 'nivel_amenaza', x.nivel_amenaza, null, 'marcado',
        `el dato dice amenaza ${x.nivel_amenaza} pero el punto cae en el polígono de amenaza ${enPoligono}: se conserva ${x.nivel_amenaza} (criterio de prevención) y se marca para visita`);
    }
    if (!enPoligono && x.nivel_amenaza !== 'baja' && propios.length) {
      anota(x, 'fuera_de_su_zona', 'latitud,longitud', `${x.lat}, ${x.lon}`, null, 'marcado', 'la ubicación cae fuera del polígono de su zona de amenaza: revisar georreferenciación');
    }
    if (!enPoligono) {
      const otra = polis.find((f) => f.properties.id_zona !== x.id_zona && pip([x.lon, x.lat], f.geometry.coordinates[0]));
      if (otra) anota(x, 'en_otra_zona', 'id_zona', x.id_zona, null, 'marcado', `está fuera de su zona ${x.id_zona} y dentro de ${otra.properties.id_zona} (${otra.properties.tipo_amenaza}): posible amenaza múltiple, revisar`);
    }
  }
}

/** Hogares: grupos superpuestos y coherencia con el inmueble (los hogares son la fuente más fina). */
export function validarHogares(hogares, inmuebles, registro) {
  for (const h of hogares) {
    const vul = Number(h.menores_5 || 0) + Number(h.adultos_mayores || 0) + Number(h.personas_discapacidad || 0);
    if (vul > Number(h.num_personas)) registro.push({ tabla: 'hogares', id_registro: h.id_hogar, regla: 'grupos_superpuestos', campo: 'menores_5,adultos_mayores,personas_discapacidad', valor_original: `${vul} en ${h.num_personas} personas`, valor_corregido: null, accion: 'marcado', motivo: 'más personas en grupos vulnerables que integrantes: una persona puede estar en dos grupos; se conserva' });
  }
  const porInm = new Map();
  for (const h of hogares) {
    const a = porInm.get(h.id_inmueble) ?? porInm.set(h.id_inmueble, { num_hogares: 0, num_personas: 0, menores_5: 0, adultos_mayores: 0, personas_discapacidad: 0 }).get(h.id_inmueble);
    a.num_hogares++;
    for (const c of ['num_personas', 'menores_5', 'adultos_mayores', 'personas_discapacidad']) a[c] += Number(h[c]) || 0;
  }
  for (const x of inmuebles) {
    const a = porInm.get(x.id_inmueble);
    const anota = (regla, campo, o, c, accion, motivo) => { registro.push({ tabla: 'inmuebles', id_registro: x.id_inmueble, regla, campo, valor_original: o, valor_corregido: c, accion, motivo }); x.alertas_calidad.push(motivo); };
    if (!a) {
      if (x.num_personas > 0) anota('sin_hogares', 'hogares', null, null, 'marcado', 'tiene personas pero ningún hogar en hogares.csv: vulnerabilidad social parcial');
      continue;
    }
    for (const c of ['num_hogares', 'num_personas', 'menores_5', 'adultos_mayores', 'personas_discapacidad']) {
      if (a[c] !== x[c]) { anota('personas_no_cuadran', c, x[c], a[c], 'corregido', `el inmueble dice ${c} = ${x[c]} y sus hogares suman ${a[c]}: se usa la suma de los hogares`); x[c] = a[c]; }
    }
  }
}

// ------------------------------------------------------------------ orquestación
/**
 * Valida todas las tablas en el orden de sus llaves: zonas → estaciones → inmuebles → hogares → eventos → lluvia → costos.
 * Los inmuebles válidos salen como filas crudas (strings) para limpieza.js; después de limpiar hay que llamar
 * validarUbicacion() y validarHogares().
 */
export function validarCarga(crudos, zonas, reglasTerritorio, { hoy } = {}) {
  const reglas = reglasDe(reglasTerritorio);
  const corte = reglas.fecha_corte || hoy || hoyLocal();
  const registro = [];
  const catZonas = catalogosDeZonas(zonas);
  const ctx = { registro, hoy: corte, caja: cajaDe(reglas, zonas), reglas, catZonas, refs: { zonas: catZonas.ids }, excluidos: {} };
  const T = reglas.tablas;
  const idsDe = (filas, llave) => new Set(filas.map((f) => f[llave]));
  const excluidosDe = (crudas, validas, llave) => { const v = idsDe(validas, llave); return new Set(crudas.map((f) => f[llave]).filter((id) => !v.has(id))); };

  const estaciones = validarTabla('estaciones', crudos.estaciones ?? [], T.estaciones, ctx);
  ctx.refs.estaciones = idsDe(estaciones, 'id_estacion');
  const inmuebles = validarInmuebles(validarTabla('inmuebles', crudos.inmuebles ?? [], T.inmuebles, ctx), zonas, reglas, registro);
  ctx.refs.inmuebles = idsDe(inmuebles, 'id_inmueble');
  ctx.excluidos.inmuebles = excluidosDe(crudos.inmuebles ?? [], inmuebles, 'id_inmueble');
  const hogares = validarTabla('hogares', crudos.hogares ?? [], T.hogares, ctx);
  const eventos = validarTabla('eventos', crudos.eventos ?? [], T.eventos, ctx);
  const lluvia = validarTabla('lluvia', crudos.lluvia ?? [], T.lluvia, ctx);
  const costos = validarTabla('costos', crudos.costos ?? [], T.costos, ctx);
  return { inmuebles, hogares, eventos, estaciones, lluvia, costos, registro, reglas, fecha_corte: corte, caja: ctx.caja };
}

// ------------------------------------------------------------------ resumen
export const NOMBRE_REGLA = {
  duplicado: 'Filas duplicadas',
  llave_repetida: 'Mismo id con datos distintos',
  espacios_sobrantes: 'Espacios sobrantes en identificadores',
  coordenadas_invertidas: 'Coordenadas con latitud y longitud invertidas',
  otro_sistema_referencia: 'Coordenadas en otro sistema de referencia',
  fuera_del_municipio: 'Coordenadas fuera del municipio',
  barrio_mal_escrito: 'Barrios mal escritos (mayúsculas, tildes, espacios)',
  categoria_mal_escrita: 'Categorías mal escritas',
  categoria_desconocida: 'Categorías fuera del catálogo',
  campo_clave_vacio: 'Campos clave vacíos',
  vacio_material: 'Material vacío (imputado)',
  vacio_estado: 'Estado estructural vacío (imputado)',
  valor_imposible: 'Valores imposibles o fuera de rango',
  valor_atipico: 'Valores atípicos',
  numero_mal_escrito: 'Números mal escritos (coma decimal, espacios)',
  anio_imposible: 'Año de construcción imposible',
  fecha_invalida: 'Fechas inválidas o futuras',
  fecha_formato: 'Fechas en otro formato',
  visita_anterior_a_construccion: 'Visita técnica anterior a la construcción',
  id_huerfano: 'Ids huérfanos (apuntan a un registro que no existe)',
  inconsistente_con_zona: 'Tipo de amenaza o localidad distinta a la de su zona',
  nivel_amenaza_inconsistente: 'Nivel de amenaza distinto al de su polígono',
  fuera_de_su_zona: 'Ubicación fuera del polígono de su zona',
  en_otra_zona: 'Ubicado dentro de otra zona de amenaza',
  grupos_superpuestos: 'Casos con más personas vulnerables que residentes (una persona en dos grupos)',
  personas_no_cuadran: 'Personas del inmueble ≠ suma de sus hogares',
  sin_hogares: 'Inmuebles con personas y sin hogares',
  construccion_2026: 'Construcciones nuevas de 2026 en zona de amenaza',
};

// Tipos de error que pidió el reto (para el conteo por tipo).
export const TIPO_REGLA = {
  duplicados: ['duplicado', 'llave_repetida'],
  coordenadas: ['coordenadas_invertidas', 'otro_sistema_referencia', 'fuera_del_municipio'],
  ids_huerfanos: ['id_huerfano'],
  valores_imposibles: ['valor_imposible', 'valor_atipico', 'numero_mal_escrito', 'anio_imposible', 'personas_no_cuadran'],
  categorias_mal_escritas: ['barrio_mal_escrito', 'categoria_mal_escrita', 'categoria_desconocida', 'espacios_sobrantes'],
  nulos_campos_clave: ['campo_clave_vacio', 'vacio_material', 'vacio_estado'],
  fechas: ['fecha_invalida', 'fecha_formato', 'visita_anterior_a_construccion'],
  fuera_de_su_zona: ['fuera_de_su_zona', 'en_otra_zona', 'nivel_amenaza_inconsistente', 'inconsistente_con_zona'],
  observaciones: ['construccion_2026', 'sin_hogares', 'grupos_superpuestos'],
};
const TIPO_DE = Object.fromEntries(Object.entries(TIPO_REGLA).flatMap(([t, rs]) => rs.map((r) => [r, t])));

// Reglas que bajan la confiabilidad del dato del inmueble (las demás son avisos operativos o correcciones exactas).
const BAJAN_CONFIANZA = new Set(['vacio_material', 'vacio_estado', 'fuera_de_su_zona', 'nivel_amenaza_inconsistente', 'valor_imposible', 'anio_imposible', 'fecha_invalida', 'categoria_desconocida', 'personas_no_cuadran', 'sin_hogares', 'fuera_del_municipio', 'otro_sistema_referencia', 'en_otra_zona', 'inconsistente_con_zona']);

/** Resumen para la API, la vista y el chat. */
export function resumenCalidad(registro, inmuebles, filasCrudas, { zonas, crudosInmuebles } = {}) {
  const porRegla = new Map();
  const acc = { corregido: 'corregidos', imputado: 'imputados', excluido: 'excluidos', marcado: 'marcados' };
  for (const r of registro) {
    const key = `${r.tabla}|${r.regla}`;
    const a = porRegla.get(key) ?? porRegla.set(key, { tabla: r.tabla, regla: r.regla, tipo: TIPO_DE[r.regla] ?? 'otros', nombre: NOMBRE_REGLA[r.regla] ?? r.regla, registros: 0, corregidos: 0, imputados: 0, excluidos: 0, marcados: 0, ejemplo: r.motivo }).get(key);
    a.registros++;
    a[acc[r.accion]]++;
  }
  const porTipo = Object.fromEntries([...Object.keys(TIPO_REGLA), 'otros'].map((t) => [t, { registros: 0, corregidos: 0, imputados: 0, excluidos: 0, marcados: 0 }]));
  for (const a of porRegla.values()) for (const k of ['registros', 'corregidos', 'imputados', 'excluidos', 'marcados']) porTipo[a.tipo][k] += a[k];
  if (!porTipo.otros.registros) delete porTipo.otros;

  const afectados = new Map();
  for (const r of registro) if (r.tabla === 'inmuebles' && BAJAN_CONFIANZA.has(r.regla)) afectados.set(r.id_registro, (afectados.get(r.id_registro) ?? 0) + 1);
  // Inmuebles excluidos por zona (de la fila cruda: el inmueble ya no está en los válidos).
  const zonaCruda = new Map((crudosInmuebles ?? []).map((f) => [f.id_inmueble, f.id_zona]));
  const validos = new Set(inmuebles.map((x) => x.id_inmueble));
  const excluidosZona = new Map();
  for (const r of registro) {
    if (r.tabla !== 'inmuebles' || r.accion !== 'excluido' || r.regla === 'duplicado' || validos.has(r.id_registro)) continue;
    const z = zonaCruda.get(r.id_registro);
    if (z) excluidosZona.set(z, (excluidosZona.get(z) ?? new Set()).add(r.id_registro));
  }
  const nombres = new Map((zonas?.features ?? []).map((f) => [f.properties?.id_zona, f.properties?.nombre_zona]));
  const zs = new Map();
  for (const x of inmuebles) {
    const z = zs.get(x.id_zona) ?? zs.set(x.id_zona, { id_zona: x.id_zona, nombre_zona: nombres.get(x.id_zona) ?? null, inmuebles: 0, con_hallazgos: 0, excluidos: 0 }).get(x.id_zona);
    z.inmuebles++;
    if (afectados.has(x.id_inmueble)) z.con_hallazgos++;
  }
  for (const [id, s] of excluidosZona) if (zs.has(id)) zs.get(id).excluidos = s.size;
  const confiabilidad = [...zs.values()].map((z) => {
    const base = z.inmuebles + z.excluidos;
    const pct = Math.round((1000 * (z.inmuebles - z.con_hallazgos)) / Math.max(1, base)) / 10;
    return { ...z, confiable_pct: pct, nivel: pct >= 95 ? 'alta' : pct >= 85 ? 'media' : 'baja' };
  }).sort((a, b) => a.confiable_pct - b.confiable_pct || a.id_zona.localeCompare(b.id_zona));
  const totInm = inmuebles.length;
  const tot = (a) => registro.filter((r) => r.accion === a).length;
  return {
    filas_leidas: filasCrudas,
    hallazgos: registro.length,
    corregidos: tot('corregido'),
    imputados: tot('imputado'),
    excluidos: tot('excluido'),
    marcados: tot('marcado'),
    inmuebles_con_hallazgos: afectados.size,
    confiabilidad_global_pct: Math.round((1000 * (totInm - afectados.size)) / Math.max(1, totInm)) / 10,
    por_tipo: porTipo,
    por_regla: [...porRegla.values()].sort((a, b) => b.registros - a.registros),
    confiabilidad_por_zona: confiabilidad,
    nota: 'La validación corre en cada carga. Nada se borra en silencio: cada hallazgo queda en el registro con su valor original y su corrección. El modelo, el plan y los indicadores usan solo los datos validados. Confiabilidad de una zona = % de sus inmuebles sin hallazgos que afecten el dato (imputaciones, ubicación dudosa, valores fuera de rango); los excluidos cuentan como no confiables.',
  };
}

// ------------------------------------------------------------------ texto para el chat
const fmtN = (n) => Number(n ?? 0).toLocaleString('es-CO');
const fmtM = (n) => `$${Math.round((n ?? 0) / 1e6).toLocaleString('es-CO')} millones`;
const fmtPct = (n) => String(n).replace('.', ',');

/**
 * Respuesta en lenguaje claro a «¿qué errores tenía la data?». Solo cifras agregadas (sirve para ambos roles).
 * @param calidad datos.calidad (resumen + impacto)
 * @param idZona  opcional: respuesta centrada en una zona
 * @param registroZona opcional: hallazgos de los inmuebles de esa zona
 */
export function explicarCalidad(calidad, idZona = null, registroZona = null) {
  const c = calidad;
  const TIPO_TEXTO = {
    duplicados: 'filas duplicadas', coordenadas: 'coordenadas mal escritas (invertidas, en otro sistema o fuera del municipio)',
    ids_huerfanos: 'ids huérfanos', valores_imposibles: 'valores imposibles o atípicos', categorias_mal_escritas: 'categorías o barrios mal escritos',
    nulos_campos_clave: 'vacíos en campos clave', fechas: 'fechas inválidas, futuras o incoherentes', fuera_de_su_zona: 'ubicaciones que no cuadran con su zona',
  };
  const tipos = Object.entries(c.por_tipo ?? {}).filter(([t, x]) => TIPO_TEXTO[t] && x.registros);
  const nErrores = tipos.reduce((a, [, x]) => a + x.registros, 0);
  const obs = c.por_tipo?.observaciones?.registros ?? 0;
  // Si en un tipo solo hubo una regla, se nombra la regla («3 latitud y longitud invertidas»).
  const textoTipo = (t) => {
    const rs = c.por_regla.filter((r) => r.tipo === t);
    const una = new Set(rs.map((r) => r.regla)).size === 1;
    return una ? (NOMBRE_REGLA[rs[0].regla] ?? rs[0].regla).toLowerCase() : TIPO_TEXTO[t];
  };
  const obsN = new Map();
  for (const r of c.por_regla) if (r.tipo === 'observaciones') obsN.set(r.nombre, (obsN.get(r.nombre) ?? 0) + r.registros);
  const obsTexto = [...obsN].map(([nom, n]) => `${fmtN(n)} ${nom.charAt(0).toLowerCase()}${nom.slice(1)}`).join('; ');
  if (idZona) {
    const z = c.confiabilidad_por_zona.find((x) => x.id_zona === idZona);
    if (!z) return `No tengo datos validados de la zona ${idZona}.`;
    const porRegla = new Map();
    for (const r of registroZona ?? []) porRegla.set(r.regla, (porRegla.get(r.regla) ?? 0) + 1);
    const top = [...porRegla].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([r, n]) => `${(NOMBRE_REGLA[r] ?? r).toLowerCase()} (${fmtN(n)})`).join(', ');
    return `En ${z.nombre_zona ?? z.id_zona} (${z.id_zona}) se validaron ${fmtN(z.inmuebles)} inmuebles: ${fmtN(z.con_hallazgos)} tienen algún hallazgo que afecta el dato` +
      `${z.excluidos ? ` y ${fmtN(z.excluidos)} se excluyeron` : ''}, así que la confiabilidad de la zona es ${fmtPct(z.confiable_pct)} % (${z.nivel}).` +
      (top ? ` Lo que se encontró: ${top}.` : '') + ' Cada corrección queda registrada con su valor original; los marcados se confirman en la visita técnica.';
  }
  const partes = [
    `La data traía ${fmtN(nErrores)} errores: ${tipos.map(([t, x]) => `${fmtN(x.registros)} ${textoTipo(t)}`).join('; ')}.` +
      (obs ? ` Además hay ${fmtN(obs)} observaciones que no son errores pero orientan la visita: ${obsTexto}.` : ''),
    `En total se corrigieron ${fmtN(c.corregidos)}, se imputaron ${fmtN(c.imputados)} (con un valor conservador, marcados para visita), se excluyeron ${fmtN(c.excluidos)} y se marcaron ${fmtN(c.marcados)} para revisión. Nada se borró en silencio: cada caso queda en el registro con su valor original.`,
  ];
  const i = c.impacto;
  if (i?.sin_validar && i?.validado) {
    const a = i.sin_validar, d = i.validado;
    partes.push(`El modelo, el plan y los indicadores corren solo sobre los datos validados: ${fmtN(a.inmuebles)} filas → ${fmtN(d.inmuebles)} inmuebles; críticos ${a.criticos === d.criticos ? `sin cambio (${fmtN(d.criticos)})` : `${fmtN(a.criticos)} → ${fmtN(d.criticos)}`}, ` +
      `meta ${fmtN(d.criticos)} → ${fmtN(d.criticos_despues_del_plan)}, y el costo del plan pasa de ${fmtM(a.costo_total_cop)} a ${fmtM(d.costo_total_cop)}.`);
  }
  const peor = c.confiabilidad_por_zona[0];
  if (peor) partes.push(`Confiabilidad global: ${fmtPct(c.confiabilidad_global_pct)} %. La zona con el dato menos confiable es ${peor.nombre_zona ?? peor.id_zona} (${peor.id_zona}), con ${fmtPct(peor.confiable_pct)} %.`);
  return partes.join(' ');
}
