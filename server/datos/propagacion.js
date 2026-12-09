// Propagación en cascada: dónde empieza el riesgo y hasta dónde puede llegar.
// No cambia el puntaje, la medida ni la meta: es una capa de lectura sobre el modelo.
// Documentación: docs/modelo.md, sección "Propagación en cascada".
//
// Fuentes normativas:
//  - Decreto 2811 de 1974 (Código de Recursos Naturales), art. 83 d): faja paralela al cauce
//    de hasta 30 m de ancho (ronda hídrica). Se usa como banda de exposición aguas abajo.
//  - Decreto 1807 de 2014, art. 20: alertas tempranas como medida no estructural.
// Todo lo demás (sentido del flujo, radio de alcance en ladera, distancias de salto del fuego)
// es SUPUESTO NUESTRO y queda listado en `supuestos` de cada zona.

const RONDA_M = 30; // Decreto 2811 de 1974, art. 83
const LADERA = { base_m: 20, m_por_punto_pendiente: 1, tope_m: 80 };
const FUEGO = { origen_vegetacion_m: 30, salto_m: 10, salto_combustible_m: 15, saltos: 3 };
const COMBUSTIBLES = new Set(['Madera', 'Materiales recuperados']);
const PASO_MUESTREO_M = 1;

// Tipos de evento de eventos_historicos.csv que corresponden a cada cadena.
// "Encharcamiento" no se cuenta en inundación: es agua acumulada, no desborde del cauce.
const EVENTOS = {
  inundacion: ['Inundación', 'Arrastre por corriente'],
  deslizamiento: ['Deslizamiento', 'Agrietamiento de viviendas', 'Caída de muro'],
  incendio_forestal: ['Incendio que alcanzó viviendas'],
};

const SUPUESTOS = {
  inundacion: [
    'Sentido del flujo: el orden de los puntos del cauce (LineString) marca aguas arriba → aguas abajo, porque el sample no trae elevación (supuesto nuestro).',
    'Punto de desborde: el primer punto del cauce, en el sentido del flujo, que cruza o está dentro del polígono de amenaza alta (supuesto nuestro).',
    `Banda de exposición: ${RONDA_M} m a cada lado del cauce, tomada de la ronda hídrica del Decreto 2811 de 1974, art. 83 (fuente oficial). Se mide con la geometría, no con distancia_cauce_m.`,
    'Se cuentan inmuebles de cualquier zona de inundación cuya proyección sobre el cauce cae aguas abajo del desborde (supuesto nuestro).',
    'Calibración: eventos de tipo "Inundación" y "Arrastre por corriente" de la zona; "Encharcamiento" no es desborde del cauce y no se cuenta (supuesto nuestro).',
  ],
  deslizamiento: [
    'Origen: inmuebles en riesgo crítico o alto dentro de la amenaza alta de la ladera.',
    `Radio de alcance: ${LADERA.base_m} m + ${LADERA.m_por_punto_pendiente} m por cada punto de pendiente_terreno_pct del origen, con tope de ${LADERA.tope_m} m (supuesto nuestro: el SGC calcula el alcance con estudios de detalle que no tenemos).`,
    '"Ladera abajo" = alejándose del centroide del polígono de amenaza alta, hacia la amenaza media o fuera de la alta (supuesto nuestro: no hay modelo de elevación).',
    'Solo se cuentan inmuebles de la misma zona.',
  ],
  incendio_forestal: [
    `Origen: inmuebles de la zona a ${FUEGO.origen_vegetacion_m} m o menos de la cobertura vegetal (distancia_vegetacion_m).`,
    `Salto: el fuego pasa a vecinas a ${FUEGO.salto_m} m o menos; a ${FUEGO.salto_combustible_m} m o menos si una de las dos es de madera o materiales recuperados. Hasta ${FUEGO.saltos} saltos (búsqueda en anchura). Supuesto nuestro: no hay norma colombiana con esa distancia.`,
    'Para el material se usa el valor de cálculo (imputado cuando falta en la fuente, ver limpieza).',
  ],
};

// ------------------------------------------------------------------ geometría plana local
// Proyección equirrectangular centrada en la zona de estudio: error < 0,1 % a esta escala.
const LAT0 = 10.98;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 110540;
const P = ([lon, lat]) => [lon * KX, lat * KY];
const L = ([x, y]) => [x / KX, y / KY];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const r1 = (x) => Math.round(x * 10) / 10;
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const lonlat = (p) => L(p).map(r6);

function dentro([x, y], anillo) {
  let d = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}

/** Línea proyectada con su abscisa acumulada (m). */
function linea(coords) {
  const pts = coords.map(P);
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + dist(pts[i - 1], pts[i]));
  return { pts, s, largo: s[s.length - 1] };
}
const puntoEn = (ln, t) => {
  for (let i = 1; i < ln.pts.length; i++) {
    if (t <= ln.s[i] || i === ln.pts.length - 1) {
      const a = ln.pts[i - 1], b = ln.pts[i], f = Math.min(1, Math.max(0, (t - ln.s[i - 1]) / (ln.s[i] - ln.s[i - 1] || 1)));
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
  }
  return ln.pts[0];
};
/** Proyección de un punto sobre la línea: { s (abscisa), d (distancia perpendicular) }. */
function proyectar(ln, q) {
  let best = { s: 0, d: Infinity };
  for (let i = 1; i < ln.pts.length; i++) {
    const a = ln.pts[i - 1], b = ln.pts[i];
    const vx = b[0] - a[0], vy = b[1] - a[1], l2 = vx * vx + vy * vy || 1;
    const f = Math.max(0, Math.min(1, ((q[0] - a[0]) * vx + (q[1] - a[1]) * vy) / l2));
    const p = [a[0] + vx * f, a[1] + vy * f];
    const d = dist(p, q);
    if (d < best.d) best = { s: ln.s[i - 1] + f * Math.sqrt(l2), d };
  }
  return best;
}
/** Tramo de la línea desde la abscisa t0 hasta el final, en [lon, lat]. */
const tramoDesde = (ln, t0) => [puntoEn(ln, t0), ...ln.pts.filter((_, i) => ln.s[i] > t0)].map(lonlat);

/** Círculo aproximado (polígono) de radio r alrededor de un punto proyectado. */
const circulo = (c, r, n = 32) => {
  const ring = [];
  for (let k = 0; k <= n; k++) { const a = (2 * Math.PI * k) / n; ring.push(lonlat([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)])); }
  return ring;
};

// ------------------------------------------------------------------ utilidades de salida
const feature = (geometry, properties) => ({ type: 'Feature', geometry, properties });
const sumar = (xs, k) => xs.reduce((a, x) => a + (x[k] || 0), 0);

function resumen(expuestas, inm, id_zona) {
  const xs = expuestas.map((e) => inm.get(e.id_inmueble));
  const vul = { menores_5: sumar(xs, 'menores_5'), adultos_mayores: sumar(xs, 'adultos_mayores'), discapacidad: sumar(xs, 'personas_discapacidad') };
  return {
    inmuebles_expuestos: xs.length,
    viviendas_expuestas: xs.filter((x) => x.num_hogares > 0).length,
    personas_expuestas: sumar(xs, 'num_personas'),
    vulnerables_expuestos: { ...vul, total: vul.menores_5 + vul.adultos_mayores + vul.discapacidad },
    fuera_de_la_zona: xs.filter((x) => x.id_zona !== id_zona).length,
    por_nivel: Object.fromEntries(['critico', 'alto', 'medio', 'bajo'].map((n) => [n, xs.filter((x) => x.nivel === n).length])),
  };
}

function historico(eventos, id_zona, tipo) {
  const tipos = EVENTOS[tipo] ?? [];
  const evs = eventos.filter((e) => e.id_zona === id_zona && tipos.includes(e.tipo_evento));
  const v = evs.map((e) => Number(e.viviendas_afectadas) || 0);
  return {
    eventos: evs.length,
    tipos_evento: tipos,
    prom_viviendas_afectadas: v.length ? r1(v.reduce((a, b) => a + b, 0) / v.length) : null,
    max_viviendas_afectadas: v.length ? Math.max(...v) : null,
  };
}

const exp = (x, salto, distancia_m, extra = {}) => ({
  id_inmueble: x.id_inmueble, lat: x.lat, lon: x.lon, salto, distancia_m: r1(distancia_m), nivel: x.nivel, id_zona: x.id_zona, medida: x.medida, ...extra,
});
const ptExp = (e) => feature({ type: 'Point', coordinates: [e.lon, e.lat] }, { tipo: 'expuesta', capa: 'expuesta', id_inmueble: e.id_inmueble, salto: e.salto, nivel: e.nivel, distancia_m: e.distancia_m });

// ------------------------------------------------------------------ geometría de zonas
function geometria(zonas) {
  const g = new Map();
  for (const f of zonas.features) {
    const p = f.properties;
    const z = g.get(p.id_zona) ?? g.set(p.id_zona, { id_zona: p.id_zona, tipo_amenaza: p.tipo_amenaza, nombre_zona: p.nombre_zona }).get(p.id_zona);
    if (p.elemento === 'zona' && p.nivel_amenaza === 'alta') { z.alta = f.geometry.coordinates[0]; }
    if (p.elemento === 'zona' && p.nivel_amenaza === 'media') { z.media = f.geometry.coordinates[0]; }
    if (p.elemento === 'cauce') z.cauce = f.geometry.coordinates;
  }
  return g;
}

// ------------------------------------------------------------------ inundación
function inundacion(z, ctx) {
  const ln = linea(z.cauce);
  const anillo = z.alta.map(P);
  // Primer punto (en el sentido del flujo) que está dentro del polígono de amenaza alta.
  let s0 = null;
  for (let t = 0; t <= ln.largo; t += PASO_MUESTREO_M) if (dentro(puntoEn(ln, t), anillo)) { s0 = t; break; }
  let criterio = 'primer punto del cauce dentro de la amenaza alta';
  if (s0 == null) {
    // Si el cauce no toca la amenaza alta, el punto del cauce más cercano a ella.
    let best = Infinity;
    for (let t = 0; t <= ln.largo; t += PASO_MUESTREO_M) {
      const q = puntoEn(ln, t), d = Math.min(...anillo.map((v) => dist(v, q)));
      if (d < best) { best = d; s0 = t; }
    }
    criterio = 'punto del cauce más cercano a la amenaza alta (el cauce no la toca)';
  }
  const pDesborde = puntoEn(ln, s0);

  const expuestas = [];
  for (const x of ctx.inmuebles) {
    if (x.tipo_amenaza !== 'inundacion') continue;
    const { s, d } = proyectar(ln, P([x.lon, x.lat]));
    if (s >= s0 && d <= RONDA_M) {
      expuestas.push(exp(x, 1, d, { distancia_cauce_m_fuente: x.distancia_cauce_m, aguas_abajo_m: r1(s - s0) }));
    }
  }
  expuestas.sort((a, b) => a.aguas_abajo_m - b.aguas_abajo_m);

  const plan = ctx.plan.get(z.id_zona);
  const obra = plan?.costeo?.obra_colectiva ?? null;
  const tramo = tramoDesde(ln, s0);
  const desborde = lonlat(pDesborde);
  return {
    origen: { tipo: 'punto_desborde', coords: desborde, criterio, abscisa_m: r1(s0) },
    expuestas,
    tramo_aguas_abajo_m: r1(ln.largo - s0),
    corta_la_cadena: {
      medida: 'mitigar',
      descripcion: `Limpieza y mantenimiento del cauce en el tramo del desborde${obra ? ` (en el plan: ${obra})` : ''}, más alerta por umbral de lluvia${plan?.alerta_temprana ? ` de ${plan.alerta_temprana.umbral_lluvia_mm_h} mm/h` : ''}. La limpieza reduce la probabilidad del desborde; la alerta da tiempo para evacuar a las viviendas de la ronda. Ninguna de las dos saca viviendas de la ronda: eso solo lo hace la reubicación.`,
      fuente: 'Plan por zona (obra colectiva); Decreto 1807 de 2014, art. 20 (alerta temprana); Decreto 2811 de 1974, art. 83 (ronda de 30 m)',
      en_el_plan: Boolean(obra),
      alerta_temprana: plan?.alerta_temprana ?? null,
      expuestas_en_ronda_con_reubicacion: expuestas.filter((e) => e.medida === 'reubicar').length,
    },
    geojson: [
      feature({ type: 'Point', coordinates: desborde }, { tipo: 'origen', capa: 'origen', origen: 'punto_desborde' }),
      feature({ type: 'LineString', coordinates: tramo }, { tipo: 'cauce', capa: 'tramo_aguas_abajo', largo_m: r1(ln.largo - s0), ronda_m: RONDA_M }),
    ],
    geojson_publico: [
      feature({ type: 'Point', coordinates: desborde }, { tipo: 'origen', capa: 'origen', origen: 'punto_desborde' }),
      feature({ type: 'LineString', coordinates: tramo }, { tipo: 'cauce', capa: 'tramo_aguas_abajo', largo_m: r1(ln.largo - s0), ronda_m: RONDA_M }),
    ],
  };
}

// ------------------------------------------------------------------ deslizamiento
function deslizamiento(z, ctx) {
  const anillo = z.alta.map(P);
  const verts = anillo.slice(0, -1);
  const c = [sumar(verts.map((v) => ({ v: v[0] })), 'v') / verts.length, sumar(verts.map((v) => ({ v: v[1] })), 'v') / verts.length];
  const deZona = ctx.inmuebles.filter((x) => x.id_zona === z.id_zona);
  const origenes = deZona.filter((x) => x.nivel_amenaza === 'alta' && (x.nivel === 'critico' || x.nivel === 'alto'));
  const idsOrigen = new Set(origenes.map((x) => x.id_inmueble));

  const mejor = new Map(); // id -> { x, d, desde }
  const saltos = [];
  const radio = new Map(); // id origen -> radio de alcance (m)
  for (const o of origenes) {
    const po = P([o.lon, o.lat]);
    const r = Math.min(LADERA.tope_m, LADERA.base_m + LADERA.m_por_punto_pendiente * (o.pendiente_terreno_pct ?? 0));
    const out = [po[0] - c[0], po[1] - c[1]]; // sentido "ladera abajo": alejándose del centroide
    for (const h of deZona) {
      if (h.id_inmueble === o.id_inmueble || idsOrigen.has(h.id_inmueble)) continue;
      const ph = P([h.lon, h.lat]);
      const d = dist(po, ph);
      if (d > r || (ph[0] - po[0]) * out[0] + (ph[1] - po[1]) * out[1] <= 0) continue;
      saltos.push({ o, h, d });
      if (!mejor.has(h.id_inmueble) || mejor.get(h.id_inmueble).d > d) mejor.set(h.id_inmueble, { x: h, d, desde: o.id_inmueble });
    }
    radio.set(o.id_inmueble, r);
  }
  const expuestas = [
    ...origenes.map((o) => exp(o, 0, 0, { radio_m: r1(radio.get(o.id_inmueble)) })),
    ...[...mejor.values()].sort((a, b) => a.d - b.d).map(({ x, d, desde }) => exp(x, 1, d, { desde })),
  ];
  // Corta la cadena: muro y drenaje (mitigar) o reubicación en la vivienda de origen.
  const cortan = new Set(origenes.filter((o) => o.medida === 'mitigar' || o.medida === 'reubicar').map((o) => o.id_inmueble));
  const siguen = new Set(saltos.filter((s) => !cortan.has(s.o.id_inmueble)).map((s) => s.h.id_inmueble));
  const geo = [
    ...origenes.map((o) => feature({ type: 'Point', coordinates: [o.lon, o.lat] }, { tipo: 'origen', capa: 'origen', origen: 'vivienda', id_inmueble: o.id_inmueble, nivel: o.nivel, medida: o.medida, radio_m: r1(radio.get(o.id_inmueble)) })),
    ...origenes.map((o) => feature({ type: 'Polygon', coordinates: [circulo(P([o.lon, o.lat]), radio.get(o.id_inmueble))] }, { tipo: 'radio', capa: 'radio', id_inmueble: o.id_inmueble, radio_m: r1(radio.get(o.id_inmueble)) })),
    ...saltos.map((s) => feature({ type: 'LineString', coordinates: [[s.o.lon, s.o.lat], [s.h.lon, s.h.lat]] }, { tipo: 'salto', capa: 'salto', desde: s.o.id_inmueble, hasta: s.h.id_inmueble, salto: 1, distancia_m: r1(s.d) })),
  ];
  return {
    origen: { tipo: 'viviendas', ids: origenes.map((o) => o.id_inmueble), centroide_amenaza_alta: lonlat(c) },
    expuestas,
    corta_la_cadena: {
      medida: 'mitigar o reubicar',
      descripcion: `Muro de contención y drenaje en la vivienda de origen (${origenes.filter((o) => o.medida === 'mitigar').length} en el plan) o reubicación si su medida es reubicar (${origenes.filter((o) => o.medida === 'reubicar').length}). ${origenes.length === cortan.size ? 'Todos los orígenes tienen una de esas dos medidas en el plan.' : `${origenes.length - cortan.size} ${origenes.length - cortan.size === 1 ? 'origen queda' : 'orígenes quedan'} sin una de esas dos medidas (${[...new Set(origenes.filter((o) => !cortan.has(o.id_inmueble)).map((o) => o.medida))].join(', ')}): la visita técnica debe definir su medida.`}`,
      fuente: 'Plan por zona (reglas R1L, R1M y R3); SGC 2016 §6.3 y Decreto 1807 de 2014, art. 18 (mitigabilidad)',
      en_el_plan: cortan.size > 0,
      origenes_cortados: cortan.size,
      origenes_sin_corte: origenes.length - cortan.size,
      expuestas_por_propagacion_despues: siguen.size,
    },
    geojson: geo,
    geojson_publico: [feature({ type: 'Polygon', coordinates: [z.media ?? z.alta] }, { tipo: 'area', capa: 'area', descripcion: 'Ladera (amenaza alta y media) donde puede ocurrir la propagación' })],
  };
}

// ------------------------------------------------------------------ incendio
function incendio(z, ctx) {
  const origenes = ctx.inmuebles.filter((x) => x.id_zona === z.id_zona && x.distancia_vegetacion_m != null && x.distancia_vegetacion_m <= FUEGO.origen_vegetacion_m);
  const pts = new Map(ctx.inmuebles.map((x) => [x.id_inmueble, P([x.lon, x.lat])]));
  const comb = (x) => COMBUSTIBLES.has(ctx.material(x));
  const visit = new Map(origenes.map((o) => [o.id_inmueble, { x: o, salto: 0, d: 0, desde: null }]));
  const saltos = [];
  let frente = origenes;
  for (let k = 1; k <= FUEGO.saltos && frente.length; k++) {
    const nuevo = [];
    for (const a of frente) {
      const pa = pts.get(a.id_inmueble);
      for (const b of ctx.inmuebles) {
        if (visit.has(b.id_inmueble)) continue;
        const d = dist(pa, pts.get(b.id_inmueble));
        const lim = comb(a) || comb(b) ? FUEGO.salto_combustible_m : FUEGO.salto_m;
        if (d > lim) continue;
        visit.set(b.id_inmueble, { x: b, salto: k, d, desde: a.id_inmueble });
        saltos.push({ a, b, d, k });
        nuevo.push(b);
      }
    }
    frente = nuevo;
  }
  const expuestas = [...visit.values()].sort((a, b) => a.salto - b.salto || a.d - b.d).map(({ x, salto, d, desde }) => exp(x, salto, d, { desde, distancia_vegetacion_m: x.distancia_vegetacion_m }));
  const plan = ctx.plan.get(z.id_zona);
  const obra = plan?.costeo?.obra_colectiva ?? null;
  return {
    origen: { tipo: 'viviendas', ids: origenes.map((o) => o.id_inmueble) },
    expuestas,
    corta_la_cadena: {
      medida: 'vigilar',
      descripcion: `Franja cortafuego de 30 m en el borde de la vegetación${obra ? ` (en el plan: ${obra})` : ''}: separa a los ${origenes.length} orígenes de la cobertura vegetal y la cadena vuelve a cero.`,
      fuente: 'Plan por zona (obra colectiva, regla R3F); ancho de 30 m: supuesto de costeo del plan',
      en_el_plan: Boolean(obra),
      expuestas_por_propagacion_despues: obra ? 0 : expuestas.length,
    },
    geojson: [
      ...origenes.map((o) => feature({ type: 'Point', coordinates: [o.lon, o.lat] }, { tipo: 'origen', capa: 'origen', origen: 'vivienda', id_inmueble: o.id_inmueble, distancia_vegetacion_m: o.distancia_vegetacion_m })),
      ...saltos.map((s) => feature({ type: 'LineString', coordinates: [[s.a.lon, s.a.lat], [s.b.lon, s.b.lat]] }, { tipo: 'salto', capa: 'salto', desde: s.a.id_inmueble, hasta: s.b.id_inmueble, salto: s.k, distancia_m: r1(s.d) })),
    ],
    geojson_publico: [feature({ type: 'Polygon', coordinates: [z.alta] }, { tipo: 'area', capa: 'area', descripcion: 'Borde de la cobertura vegetal (amenaza alta) donde empieza la propagación' })],
  };
}

// ------------------------------------------------------------------ API del módulo
/**
 * @param datos  Datos de cargarTodo() (inmuebles limpios con riesgo y medida, zonas, plan, eventos)
 * @param opts   { materialCalculo: Map<id_inmueble, material usado en el cálculo> }
 * @returns {object[]} una entrada por zona, ordenada por viviendas expuestas
 */
export function calcularPropagacion(datos, opts = {}) {
  const ctx = {
    inmuebles: datos.inmuebles,
    plan: new Map(datos.plan.map((p) => [p.id_zona, p])),
    material: (x) => opts.materialCalculo?.get(x.id_inmueble) ?? x.material_predominante,
  };
  const inm = new Map(datos.inmuebles.map((x) => [x.id_inmueble, x]));
  const out = [];
  for (const z of geometria(datos.zonas).values()) {
    if (!z.alta) continue;
    const f = { inundacion, deslizamiento, incendio_forestal: incendio }[z.tipo_amenaza];
    if (!f || (z.tipo_amenaza === 'inundacion' && !z.cauce)) continue;
    const r = f(z, ctx);
    const res = resumen(r.expuestas, inm, z.id_zona);
    const hist = historico(datos.eventos, z.id_zona, z.tipo_amenaza);
    const origenN = r.origen.tipo === 'viviendas' ? r.origen.ids.length : 1;
    const expPts = r.expuestas.filter((e) => e.salto >= 1).map(ptExp); // los orígenes (salto 0) ya van como 'origen'
    out.push({
      id_zona: z.id_zona,
      nombre_zona: z.nombre_zona,
      tipo_amenaza: z.tipo_amenaza,
      origen: { ...r.origen, n: origenN },
      expuestas: r.expuestas,
      ...res,
      por_propagacion: r.expuestas.filter((e) => e.salto >= 1).length,
      ...(r.tramo_aguas_abajo_m != null ? { tramo_aguas_abajo_m: r.tramo_aguas_abajo_m } : {}),
      historico: {
        ...hist,
        expuestas_vs_max: hist.max_viviendas_afectadas ? r1(res.viviendas_expuestas / hist.max_viviendas_afectadas) : null,
        lectura: hist.eventos
          ? `${res.viviendas_expuestas} viviendas expuestas frente a ${String(hist.prom_viviendas_afectadas).replace('.', ',')} afectadas en promedio y ${hist.max_viviendas_afectadas} como máximo en ${hist.eventos} eventos (2015–2026).`
          : 'Sin eventos de este tipo en la zona para calibrar.',
      },
      corta_la_cadena: r.corta_la_cadena,
      supuestos: SUPUESTOS[z.tipo_amenaza],
      geojson: { type: 'FeatureCollection', features: [...r.geojson, ...expPts] },
      _geojson_publico: { type: 'FeatureCollection', features: r.geojson_publico },
    });
  }
  out.sort((a, b) => b.viviendas_expuestas - a.viviendas_expuestas || a.id_zona.localeCompare(b.id_zona));
  return out;
}

/** Vista para el rol público (Ley 1581): solo agregados por zona, sin ids ni puntos de vivienda. */
export function propagacionPublica(z) {
  const { expuestas, geojson, _geojson_publico, origen, corta_la_cadena, ...resto } = z; // eslint-disable-line no-unused-vars
  return {
    ...resto,
    origen: origen.tipo === 'punto_desborde' ? { tipo: origen.tipo, coords: origen.coords, n: 1 } : { tipo: origen.tipo, n: origen.n },
    corta_la_cadena: {
      medida: corta_la_cadena.medida, descripcion: corta_la_cadena.descripcion, fuente: corta_la_cadena.fuente, en_el_plan: corta_la_cadena.en_el_plan,
      ...(corta_la_cadena.alerta_temprana !== undefined ? { alerta_temprana: corta_la_cadena.alerta_temprana } : {}),
    },
    geojson: _geojson_publico,
  };
}

/** Vista para el rol funcionario: todo menos la geometría pública interna. */
export function propagacionFuncionario(z) {
  const { _geojson_publico, ...resto } = z; // eslint-disable-line no-unused-vars
  return resto;
}

export const PARAMETROS_PROPAGACION = { ronda_m: RONDA_M, ladera: LADERA, fuego: FUEGO, eventos: EVENTOS };
