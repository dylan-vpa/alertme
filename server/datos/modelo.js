// Modelo de riesgo explicable (Ley 1523 de 2012, art. 4: el riesgo resulta de la
// amenaza, la vulnerabilidad y la exposición de personas y bienes).
//
//   R = Amenaza × (w1·VulnFísica + w2·VulnSocial) × Exposición        (cada factor 0–1)
//   puntaje = 100 · R^(1/3)
//
// La raíz cúbica es la media geométrica de los tres factores: no cambia el orden de los
// inmuebles, pero devuelve el puntaje a la misma escala 0–1 de cada componente (un
// puntaje de 70 significa "los tres factores en torno a 0,7"). Si cualquiera de los tres
// es 0 (p. ej. nadie expuesto tras una reubicación), el riesgo es 0.

export const VERSION = '1.1.0';

export const PESOS = {
  // Peso de cada factor en el puntaje y en la explicación (exponentes de la media geométrica
  // ponderada). La vulnerabilidad pesa más: el reto premia el impacto en poblaciones vulnerables.
  peso_amenaza: 0.35,
  peso_vulnerabilidad: 0.45,
  peso_exposicion: 0.2,
  // Combinación de vulnerabilidades
  w1_vuln_fisica: 0.6,
  w2_vuln_social: 0.4,
  // Amenaza
  amenaza_nivel: 0.5,
  amenaza_especifica: 0.3, // distancia al cauce / pendiente / distancia a vegetación
  amenaza_eventos_zona: 0.2,
  // Vulnerabilidad física (se renormalizan si una variable no aplica al tipo de amenaza)
  vf_material: 0.25,
  vf_estado: 0.25,
  vf_ocupacion_informal: 0.15,
  vf_sin_alcantarillado: 0.1, // no aplica a incendio forestal
  vf_sin_muro: 0.1, // solo deslizamiento
  vf_eventos_previos: 0.15,
  // Vulnerabilidad social
  vs_dependientes: 0.4,
  vs_sisben: 0.35,
  vs_tenencia: 0.25,
};

// Cortes del puntaje (0–100). Ver docs/modelo.md para la justificación.
export const RANGOS = { critico: [75, 100], alto: [65, 75], medio: [50, 65], bajo: [0, 50] };
export const EXPOSICION = { piso: 0.6, personas_saturacion: 9 };
export const NIVELES = ['critico', 'alto', 'medio', 'bajo'];
export const nivelDe = (p) => (p >= RANGOS.critico[0] ? 'critico' : p >= RANGOS.alto[0] ? 'alto' : p >= RANGOS.medio[0] ? 'medio' : 'bajo');

export const VALORES = {
  nivel_amenaza: { alta: 1, media: 0.6, baja: 0.25 },
  material: { 'Materiales recuperados': 1, Madera: 0.85, Bahareque: 0.7, Mixto: 0.5, 'Bloque/concreto': 0.2 },
  estado: { Malo: 1, Regular: 0.55, Bueno: 0.1 },
  sisben: { A: 1, B: 0.7, C: 0.4, D: 0.15, 'Sin encuesta': 0.6 },
  tenencia: { 'Posesión sin título': 1, Arriendo: 0.6, 'Familiar/cedida': 0.6, Propia: 0.2 },
};

const clamp = (x) => Math.max(0, Math.min(1, x));
const r1 = (x) => Math.round(x * 10) / 10;
const r3 = (x) => Math.round(x * 1000) / 1000;
const fmt = (n) => String(n).replace('.', ',');

// Factores específicos de cada tipo de amenaza (0–1).
export const factorEspecifico = {
  // Inundación: 0 m del cauce → 1; 250 m o más → 0 (lineal).
  inundacion: (x) => (x.distancia_cauce_m == null ? 0.5 : clamp(1 - x.distancia_cauce_m / 250)),
  // Deslizamiento: pendiente ≤ 5 % → 0; ≥ 45 % → 1 (lineal).
  deslizamiento: (x) => (x.pendiente_terreno_pct == null ? 0.5 : clamp((x.pendiente_terreno_pct - 5) / 40)),
  // Incendio de cobertura vegetal: 0 m de la vegetación → 1; 200 m o más → 0.
  incendio_forestal: (x) => (x.distancia_vegetacion_m == null ? 0.5 : clamp(1 - x.distancia_vegetacion_m / 200)),
};

/** Agrega hogares.csv por inmueble: Sisbén y tenencia ponderados por personas. */
export function agregarHogares(hogares) {
  const m = new Map();
  for (const h of hogares) {
    const p = Number(h.num_personas) || 0;
    const a = m.get(h.id_inmueble) ?? m.set(h.id_inmueble, { personas: 0, sisben: 0, tenencia: 0, n: 0, grupos: new Set(), tenencias: new Set() }).get(h.id_inmueble);
    const peso = Math.max(p, 1);
    a.personas += peso;
    a.sisben += peso * (VALORES.sisben[h.grupo_sisben] ?? 0.6);
    a.tenencia += peso * (VALORES.tenencia[h.tenencia] ?? 0.6);
    a.n++;
    a.grupos.add(h.grupo_sisben);
    a.tenencias.add(h.tenencia);
  }
  for (const a of m.values()) {
    a.sisben /= a.personas;
    a.tenencia /= a.personas;
  }
  return m;
}

/** Índice de eventos históricos por zona (0–1, relativo a la zona con más eventos). */
export function indiceEventos(eventos) {
  const n = new Map();
  for (const e of eventos) n.set(e.id_zona, (n.get(e.id_zona) ?? 0) + 1);
  const max = Math.max(1, ...n.values());
  return { n, max, indice: (z) => (n.get(z) ?? 0) / max };
}

/**
 * Calcula el riesgo de un inmueble.
 * @param x   inmueble limpio (de limpiarInmuebles)
 * @param ctx { hog: Map, ev }  agregados de hogares y eventos
 * @param mod modificaciones para simular medidas (post):
 *   { reubicado, bajaNivelAmenaza, factorEspecificoMult, mejoramiento, muro, alcantarillado }
 */
export function calcularRiesgo(x, ctx, mod = {}) {
  const P = PESOS;
  const t = []; // términos: { grupo, variable, etiqueta, valor, peso, x }

  // ---------- Amenaza ----------
  let nivel = x.nivel_amenaza;
  if (mod.bajaNivelAmenaza) nivel = nivel === 'alta' ? 'media' : 'baja';
  const vNivel = VALORES.nivel_amenaza[nivel] ?? 0.5;
  let vEsp = factorEspecifico[x.tipo_amenaza]?.(x) ?? 0.5;
  if (mod.factorEspecificoMult != null) vEsp *= mod.factorEspecificoMult;
  const nEv = ctx.ev.n.get(x.id_zona) ?? 0;
  const vEv = ctx.ev.indice(x.id_zona);
  const esp = {
    inundacion: ['distancia_cauce_m', 'Cercanía al cauce', x.distancia_cauce_m == null ? 'sin dato' : `${x.distancia_cauce_m} m`],
    deslizamiento: ['pendiente_terreno_pct', 'Pendiente de la ladera', x.pendiente_terreno_pct == null ? 'sin dato' : `${fmt(x.pendiente_terreno_pct)} %`],
    incendio_forestal: ['distancia_vegetacion_m', 'Cercanía a la cobertura vegetal', x.distancia_vegetacion_m == null ? 'sin dato' : `${x.distancia_vegetacion_m} m`],
  }[x.tipo_amenaza];
  t.push({ g: 'A', variable: 'nivel_amenaza', etiqueta: `Amenaza ${nivel} del sitio`, valor: nivel, peso: P.amenaza_nivel, x: vNivel });
  t.push({ g: 'A', variable: esp[0], etiqueta: esp[1], valor: esp[2], peso: P.amenaza_especifica, x: vEsp });
  t.push({ g: 'A', variable: 'eventos_zona', etiqueta: 'Emergencias históricas en la zona', valor: `${nEv} eventos 2015–2026`, peso: P.amenaza_eventos_zona, x: vEv });

  // ---------- Vulnerabilidad física ----------
  const material = x.material_calculo;
  const estado = mod.mejoramiento ? 'Bueno' : x.estado_calculo;
  const vMat = (VALORES.material[material] ?? 0.5) * (mod.mejoramiento ? 0.5 : 1); // ver EFECTOS en plan.js
  const vEst = VALORES.estado[estado] ?? 0.55;
  const informal = x.tipo_ocupacion === 'Informal';
  const aplicaAlc = x.tipo_amenaza !== 'incendio_forestal';
  const aplicaMuro = x.tipo_amenaza === 'deslizamiento';
  const sinAlc = !(mod.alcantarillado || x.tiene_alcantarillado);
  const sinMuro = !(mod.muro || x.tiene_muro_contencion);
  const vfTerms = [
    { g: 'VF', variable: 'material_predominante', etiqueta: `Material de la vivienda: ${material}${x.material_predominante ? '' : ' (imputado)'}${mod.mejoramiento ? ' reforzado' : ''}`, valor: material ?? 'sin dato', peso: P.vf_material, x: vMat },
    { g: 'VF', variable: 'estado_estructural', etiqueta: `Estado estructural ${estado.toLowerCase()}${x.estado_estructural || mod.mejoramiento ? '' : ' (imputado)'}`, valor: estado, peso: P.vf_estado, x: vEst },
    { g: 'VF', variable: 'tipo_ocupacion', etiqueta: informal ? 'Ocupación informal (sin predio legalizado)' : 'Ocupación formal', valor: x.tipo_ocupacion, peso: P.vf_ocupacion_informal, x: informal ? 1 : 0 },
    { g: 'VF', variable: 'eventos_previos', etiqueta: 'Emergencias previas en el inmueble', valor: x.eventos_previos, peso: P.vf_eventos_previos, x: clamp(x.eventos_previos / 4) },
  ];
  if (aplicaAlc) vfTerms.push({ g: 'VF', variable: 'tiene_alcantarillado', etiqueta: sinAlc ? 'Sin alcantarillado' : 'Con alcantarillado', valor: sinAlc ? 'no' : 'sí', peso: P.vf_sin_alcantarillado, x: sinAlc ? 1 : 0 });
  if (aplicaMuro) vfTerms.push({ g: 'VF', variable: 'tiene_muro_contencion', etiqueta: sinMuro ? 'Sin muro de contención' : 'Con muro de contención', valor: sinMuro ? 'no' : 'sí', peso: P.vf_sin_muro, x: sinMuro ? 1 : 0 });
  const sumPesoVF = vfTerms.reduce((a, k) => a + k.peso, 0);
  for (const k of vfTerms) k.peso /= sumPesoVF; // renormaliza a 1
  t.push(...vfTerms);

  // ---------- Vulnerabilidad social ----------
  const h = ctx.hog.get(x.id_inmueble);
  const dep = x.menores_5 + x.adultos_mayores + x.personas_discapacidad;
  const vDep = clamp(dep / 3);
  const vSis = h ? h.sisben : 0;
  const vTen = h ? h.tenencia : 0;
  const grupos = h ? [...h.grupos].join(', ') : 'sin hogares';
  const tenencias = h ? [...h.tenencias].join(', ') : 'sin hogares';
  t.push({ g: 'VS', variable: 'personas_dependientes', etiqueta: 'Menores de 5, adultos mayores y personas con discapacidad', valor: dep ? [x.menores_5 && `${x.menores_5} ${x.menores_5 === 1 ? 'menor' : 'menores'} de 5 años`, x.adultos_mayores && `${x.adultos_mayores} ${x.adultos_mayores === 1 ? 'adulto mayor' : 'adultos mayores'}`, x.personas_discapacidad && `${x.personas_discapacidad} con discapacidad`].filter(Boolean).join(', ') : 'ninguna', peso: P.vs_dependientes, x: vDep });
  t.push({ g: 'VS', variable: 'grupo_sisben', etiqueta: 'Pobreza del hogar (Sisbén)', valor: grupos, peso: P.vs_sisben, x: vSis });
  t.push({ g: 'VS', variable: 'tenencia', etiqueta: 'Tenencia insegura de la vivienda', valor: tenencias, peso: P.vs_tenencia, x: vTen });

  // ---------- Exposición ----------
  // Exposición con piso alto: E = 0,6 + 0,4·√(personas/9). Estar ocupado dentro de la zona ya es
  // exposición (bienes y uso); el número de personas solo la ajusta y no puede dominar el puntaje.
  // Reubicar deja la exposición en 0.
  const vExp = mod.reubicado ? 0 : EXPOSICION.piso + (1 - EXPOSICION.piso) * clamp(Math.sqrt(x.num_personas / EXPOSICION.personas_saturacion));

  const sumG = (g) => t.filter((k) => k.g === g).reduce((a, k) => a + k.peso * k.x, 0);
  const A = sumG('A');
  const VF = sumG('VF');
  const VS = sumG('VS');
  const V = P.w1_vuln_fisica * VF + P.w2_vuln_social * VS;
  const E = vExp;
  // Media geométrica ponderada: multiplicativa como R = A·V·E (si un factor es 0 el riesgo es 0),
  // pero cada factor entra con su peso (A 35 %, V 45 %, E 20 %).
  const puntaje = r1(100 * A ** P.peso_amenaza * V ** P.peso_vulnerabilidad * E ** P.peso_exposicion);

  // ---------- Contribuciones ----------
  // El puntaje se reparte entre Amenaza, Vulnerabilidad y Exposición en proporción a
  // peso × valor de cada factor (pesos 35 / 45 / 20 %), y dentro de cada factor según el
  // aporte (peso × valor) de cada variable. Así la suma de aportes es igual al puntaje.
  const contribuciones = [];
  const total = P.peso_amenaza * A + P.peso_vulnerabilidad * V + P.peso_exposicion * E;
  if (puntaje > 0 && total > 0) {
    const parte = { A: (puntaje * P.peso_amenaza * A) / total, V: (puntaje * P.peso_vulnerabilidad * V) / total, E: (puntaje * P.peso_exposicion * E) / total };
    for (const k of t) {
      let aporte;
      if (k.g === 'A') aporte = A > 0 ? (parte.A * k.peso * k.x) / A : 0;
      else {
        const w = k.g === 'VF' ? P.w1_vuln_fisica : P.w2_vuln_social;
        aporte = V > 0 ? (parte.V * w * k.peso * k.x) / V : 0;
      }
      contribuciones.push({ variable: k.variable, etiqueta: k.etiqueta, valor: k.valor, aporte });
    }
    contribuciones.push({ variable: 'num_personas', etiqueta: 'Personas que viven en el inmueble', valor: x.num_personas, aporte: parte.E });
  }
  const contrib = contribuciones
    .filter((c) => c.aporte >= 0.05)
    .sort((a, b) => b.aporte - a.aporte)
    .map((c) => ({ ...c, aporte: r1(c.aporte) }));

  return {
    puntaje,
    nivel: nivelDe(puntaje),
    componentes: { amenaza: r3(A), vuln_fisica: r3(VF), vuln_social: r3(VS), exposicion: r3(E) },
    contribuciones: contrib,
  };
}

export const DESCRIPCION =
  'Riesgo = Amenaza × (0,6·Vulnerabilidad física + 0,4·Vulnerabilidad social) × Exposición (Ley 1523 de 2012, art. 4). ' +
  'Cada factor va de 0 a 1 y el puntaje es la media geométrica ponderada 100 × A^0,35 × V^0,45 × E^0,20: multiplicativa (sin amenaza, vulnerabilidad o exposición no hay riesgo) y con más peso para la vulnerabilidad. ' +
  'Amenaza: nivel del sitio (50 %), cercanía al cauce, pendiente o cercanía a la vegetación según el tipo (30 %) y emergencias históricas de la zona (20 %). ' +
  'Vulnerabilidad física: material, estado estructural, ocupación informal, alcantarillado, muro de contención (solo laderas) y emergencias previas. ' +
  'Vulnerabilidad social: menores de 5, adultos mayores y personas con discapacidad, Sisbén y tenencia (desde hogares.csv). ' +
  'Exposición: 0,6 + 0,4 × raíz(personas/9), con tope en 1; reubicar la deja en 0. ' +
  'Niveles: crítico ≥ 75, alto 65–75, medio 50–65, bajo < 50.';
