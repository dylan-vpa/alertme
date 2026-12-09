// Medida por inmueble, efecto de la medida (puntaje_post), costeo y plan por zona.
import { calcularRiesgo, nivelDe, NIVELES } from './modelo.js';
import { MATERIALES_PRECARIOS } from './limpieza.js';

const RANGO_NIVEL = { critico: 3, alto: 2, medio: 1, bajo: 0 };
const fmtCop = (n) => (Math.abs(n) < 1e6 ? `$${Math.round(n / 1e3).toLocaleString('es-CO')} mil` : `$${Math.round(n / 1e6).toLocaleString('es-CO')} millones`);
const fmtN = (n) => n.toLocaleString('es-CO');

// ------------------------------------------------------------------ costos
/**
 * Lee costos_referencia.csv y devuelve los valores que usa el plan.
 * Una tarifa que falta (o no es un número positivo) NO se toma como costo 0: eso subestimaría el
 * presupuesto sin avisar. Se lanza un error que nombra las tarifas que faltan.
 */
export function tablaCostos(costos) {
  const faltan = [];
  const c = (patron) => {
    const f = costos.find((x) => String(x.intervencion ?? '').toLowerCase().includes(patron));
    const v = Number(f?.costo_referencia_cop);
    if (!f || !Number.isFinite(v) || v <= 0) { faltan.push(patron); return 0; }
    return v;
  };
  const tabla = {
    reubicacion_vivienda: c('reubicación'),
    mejoramiento_vivienda: c('mejoramiento'),
    muro_m: c('muro'),
    drenaje_m: c('drenaje'),
    canalizacion_m: c('canalización'),
    limpieza_cauce_m_anio: c('limpieza y mantenimiento'),
    cortafuego_ha: c('cortafuego'),
    visita: c('visita'),
  };
  if (faltan.length) {
    throw Object.assign(new Error(`Faltan tarifas en costos_referencia.csv (o no son un número positivo): ${faltan.join(', ')}. Sin ellas el costo del plan saldría subestimado.`), { code: 'TARIFA_FALTANTE', faltan });
  }
  return tabla;
}

// Supuestos de cantidades (documentados en docs/modelo.md).
// Efecto de las obras sobre el factor específico de amenaza (multiplicador, 1 = sin efecto).
export const EFECTOS = {
  limpieza_cauce: 0.75,
  franja_cortafuego: 0.5,
  muro_y_drenaje: 0.6,
  mejoramiento_material: 0.5, // el mejoramiento deja el estado en "Bueno" y reduce a la mitad la vulnerabilidad del material
};

export const SUPUESTOS = {
  metros_muro_por_vivienda: 12, // frente típico de un lote en ladera
  metros_drenaje_por_vivienda: 12,
  ancho_franja_cortafuego_m: 30,
  anios_limpieza_cauce: 4, // horizonte del plan (cuatrienio municipal)
};

// ------------------------------------------------------------------ geometría
const hav = (a, b) => {
  const R = 6371000, t = Math.PI / 180;
  const dLat = (b[1] - a[1]) * t, dLon = (b[0] - a[0]) * t;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
const longitud = (coords) => coords.slice(1).reduce((s, p, i) => s + hav(coords[i], p), 0);
function dentro([x, y], anillo) {
  let d = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
  }
  return d;
}
/** Longitud (m) de una línea que cae dentro de un polígono, muestreando cada ~5 m. */
function longitudDentro(linea, anillo) {
  let L = 0;
  for (let i = 1; i < linea.length; i++) {
    const a = linea[i - 1], b = linea[i], seg = hav(a, b), n = Math.max(1, Math.ceil(seg / 5));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      if (dentro([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], anillo)) L += seg / n;
    }
  }
  return L;
}

/** Datos geométricos por zona para el costeo de obras colectivas. */
export function geometriaZonas(zonas) {
  const g = new Map();
  for (const f of zonas.features) {
    const p = f.properties;
    const z = g.get(p.id_zona) ?? g.set(p.id_zona, { props: p }).get(p.id_zona);
    if (p.elemento === 'zona' && p.nivel_amenaza === 'alta') { z.anilloAlta = f.geometry.coordinates[0]; z.perimetroAlta_m = longitud(f.geometry.coordinates[0]); }
    if (p.elemento === 'zona' && p.nivel_amenaza === 'media') z.props = p;
    if (p.elemento === 'cauce') z.cauce = f.geometry.coordinates;
  }
  for (const z of g.values()) {
    if (z.cauce) {
      z.cauce_m = longitud(z.cauce);
      z.cauce_en_alta_m = z.anilloAlta ? longitudDentro(z.cauce, z.anilloAlta) : z.cauce_m;
    }
  }
  return g;
}

// ------------------------------------------------------------------ medida por inmueble
/**
 * Reglas (en orden; la primera que se cumple gana):
 *  R1 reubicar  – crítico en amenaza alta y además riesgo no mitigable en sitio:
 *                 vivienda informal en mal estado y de material precario, o
 *                 ladera ≥ 30 % sin muro, o ocupación informal a ≤ 30 m del cauce (ronda hídrica).
 *  R2 vigilar   – construcción nueva de 2026 (no se invierte en obra sobre una ocupación
 *                 reciente en zona de amenaza: visita técnica y control urbano).
 *  R1L reubicar – (ladera) crítico con ocupación informal o sin muro en pendiente ≥ 30 %,
 *                 en cualquier franja: un muro por vivienda no estabiliza una ladera ocupada
 *                 informalmente.
 *  R2 vigilar   – construcción nueva de 2026.
 *  R3F vigilar  – (incendio forestal) crítico o alto: franja cortafuego de la zona + vigilancia
 *                 en temporada seca; la vivienda no se interviene.
 *  R3 mitigar   – (inundación, ladera) riesgo crítico o alto: la obra reduce la amenaza y/o
 *                 el mejoramiento reduce la vulnerabilidad física.
 *  R4 vigilar   – riesgo medio en amenaza alta (seguimiento y visita técnica).
 *  R5 comunicar – riesgo medio o bajo: información, preparación y alerta temprana.
 */
export function decidirMedida(x, r) {
  const precaria = x.tipo_ocupacion === 'Informal' && x.estado_calculo === 'Malo' && MATERIALES_PRECARIOS.has(x.material_calculo);
  const laderaSinMuro = x.tipo_amenaza === 'deslizamiento' && !x.tiene_muro_contencion && (x.pendiente_terreno_pct ?? 0) >= 30;
  const rondaHidrica = x.tipo_amenaza === 'inundacion' && x.tipo_ocupacion === 'Informal' && x.distancia_cauce_m != null && x.distancia_cauce_m <= 30;
  if (r.nivel === 'critico' && x.nivel_amenaza === 'alta' && (precaria || laderaSinMuro || rondaHidrica)) {
    const por = [precaria && `vivienda informal de ${x.material_calculo.toLowerCase()} en mal estado`, laderaSinMuro && `ladera de ${String(x.pendiente_terreno_pct).replace('.', ',')} % sin muro de contención`, rondaHidrica && `ocupación informal a ${x.distancia_cauce_m} m del cauce, dentro de la ronda hídrica de 30 m`].filter(Boolean).join('; ');
    return { medida: 'reubicar', regla: 'R1', motivo: `Riesgo crítico en amenaza alta no mitigable en el sitio (${por}): reubicar a la familia y no volver a ocupar el predio.` };
  }
  const laderaEmpinadaSinMuro = x.tipo_amenaza === 'deslizamiento' && !x.tiene_muro_contencion && (x.pendiente_terreno_pct ?? 0) >= 30;
  if (r.nivel === 'critico' && x.tipo_amenaza === 'deslizamiento' && (x.tipo_ocupacion === 'Informal' || laderaEmpinadaSinMuro)) {
    const por = [x.tipo_ocupacion === 'Informal' && 'ocupación informal', laderaEmpinadaSinMuro && `pendiente de ${String(x.pendiente_terreno_pct).replace('.', ',')} % sin muro de contención`].filter(Boolean).join(' y ');
    return { medida: 'reubicar', regla: 'R1L', motivo: `Riesgo crítico por deslizamiento en ladera (${por}): un muro por vivienda no estabiliza la ladera; reubicar a la familia y recuperar el predio.` };
  }
  if (x.anio_construccion_aprox === 2026) {
    return { medida: 'vigilar', regla: 'R2', motivo: `Construcción nueva de 2026 en zona de amenaza ${x.nivel_amenaza}${x.fecha_ultima_visita ? '' : ' sin visita técnica'}: visita técnica y control de ocupación antes de cualquier inversión.` };
  }
  if ((r.nivel === 'critico' || r.nivel === 'alto') && x.tipo_amenaza === 'incendio_forestal') {
    return { medida: 'vigilar', regla: 'R3F', motivo: `Riesgo ${r.nivel === 'critico' ? 'crítico' : 'alto'} por incendio de cobertura vegetal: franja cortafuego en el borde de la vegetación, vigilancia en temporada seca y plan de evacuación con la familia.` };
  }
  if (r.nivel === 'critico' || r.nivel === 'alto') {
    const que = { inundacion: 'limpieza y mantenimiento del cauce', deslizamiento: 'muro de contención y drenaje', incendio_forestal: 'franja cortafuego' }[x.tipo_amenaza];
    const mej = necesitaMejoramiento(x) ? ' y mejoramiento estructural de la vivienda' : '';
    return { medida: 'mitigar', regla: 'R3', motivo: `Riesgo ${r.nivel === 'critico' ? 'crítico' : 'alto'} que se puede reducir en el sitio: ${que}${mej}.` };
  }
  if (r.nivel === 'medio' && x.nivel_amenaza === 'alta') {
    return { medida: 'vigilar', regla: 'R4', motivo: 'Riesgo medio en amenaza alta: seguimiento con visita técnica y monitoreo en temporada de lluvias.' };
  }
  return { medida: 'comunicar', regla: 'R5', motivo: `Riesgo ${r.nivel}: informar a la familia, plan familiar de emergencia y alertas tempranas.` };
}

const necesitaMejoramiento = (x) => x.estado_calculo !== 'Bueno' || MATERIALES_PRECARIOS.has(x.material_calculo);

// ------------------------------------------------------------------ efecto y costeo
/**
 * Aplica las medidas, recalcula el riesgo (post) y costea.
 * Obras colectivas: si en una zona hay al menos un inmueble a mitigar, se ejecuta la obra
 * de la zona (canalización del cauce o franja cortafuego) y su efecto cubre a TODOS los
 * inmuebles de esa zona que no se reubican.
 */
export function aplicarMedidas(items, ctx, geo, costos) {
  const C = tablaCostos(costos);
  const zonasConObra = new Set(items.filter((i) => (i.medida === 'mitigar' && i.x.tipo_amenaza === 'inundacion') || i.regla === 'R3F').map((i) => i.x.id_zona));

  for (const it of items) {
    const { x } = it;
    const mod = {};
    const visita = x.fecha_ultima_visita ? 0 : C.visita;
    let costo = 0;
    if (it.medida === 'reubicar') {
      mod.reubicado = true;
      costo = C.reubicacion_vivienda * Math.max(1, x.num_hogares) + visita;
    } else {
      if (zonasConObra.has(x.id_zona)) {
        // Limpieza del cauce: menos desbordamientos, pero la zona sigue siendo inundable.
        if (x.tipo_amenaza === 'inundacion') mod.factorEspecificoMult = EFECTOS.limpieza_cauce;
        // Franja cortafuego: el fuego llega con mucha menos probabilidad a las viviendas.
        if (x.tipo_amenaza === 'incendio_forestal') mod.factorEspecificoMult = EFECTOS.franja_cortafuego;
      }
      if (it.medida === 'mitigar') {
        if (necesitaMejoramiento(x)) { mod.mejoramiento = true; costo += C.mejoramiento_vivienda; }
        if (x.tipo_amenaza !== 'incendio_forestal') mod.alcantarillado = true; // conexión incluida en el mejoramiento/obra
        if (x.tipo_amenaza === 'deslizamiento') {
          mod.factorEspecificoMult = EFECTOS.muro_y_drenaje; // muro + drenaje: ladera más estable
          if (!x.tiene_muro_contencion) { mod.muro = true; costo += SUPUESTOS.metros_muro_por_vivienda * C.muro_m; }
          costo += SUPUESTOS.metros_drenaje_por_vivienda * C.drenaje_m;
        }
        costo += visita;
      }
      if (it.medida === 'vigilar') costo = C.visita; // visita técnica (y control urbano)
    }
    const post = calcularRiesgo(x, ctx, mod);
    it.puntaje_post = post.puntaje;
    it.nivel_post = post.nivel;
    it.costo_cop = costo;
  }

  // Aproximación de la prueba de mitigabilidad (inspirada en SGC 2016 §6.3 y el Decreto 1807 de 2014,
  // art. 18). NO es la prueba oficial: el art. 18 exige evaluar la viabilidad técnica, financiera y
  // urbanística de las alternativas, y aquí solo se mira si la medida simulada (obra + mejoramiento)
  // saca del riesgo alto según nuestro puntaje. Se aplica solo a críticos asignados a mitigar: un
  // crítico que seguiría en alto o crítico se reubica (regla R1M). Los altos que siguen altos
  // conservan "mitigar".
  for (const it of items) {
    if (it.medida !== 'mitigar' || it.nivel !== 'critico' || RANGO_NIVEL[it.nivel_post] < 2) continue;
    const { x } = it;
    it.motivo = `Riesgo crítico que no se mitiga en el sitio según el modelo: con obra y mejoramiento seguiría en riesgo ${it.nivel_post === 'critico' ? 'crítico' : 'alto'} (${String(it.puntaje_post).replace('.', ',')} puntos). Por eso se propone reubicar a la familia. Es una aproximación de la prueba de mitigabilidad (Decreto 1807 de 2014, art. 18; SGC 2016 §6.3), no la prueba oficial: confirmar la viabilidad técnica, financiera y urbanística en el estudio detallado.`;
    it.medida = 'reubicar';
    it.regla = 'R1M';
    const post = calcularRiesgo(x, ctx, { reubicado: true });
    it.puntaje_post = post.puntaje;
    it.nivel_post = post.nivel;
    it.costo_cop = C.reubicacion_vivienda * Math.max(1, x.num_hogares) + (x.fecha_ultima_visita ? 0 : C.visita);
  }

  // Costo de la obra colectiva de cada zona (se suma a "mitigar" en el plan).
  const obra = new Map();
  for (const z of zonasConObra) {
    const g = geo.get(z);
    const tipo = g.props.tipo_amenaza;
    if (tipo === 'inundacion') {
      const m = g.cauce_en_alta_m ?? g.cauce_m ?? 0;
      obra.set(z, {
        descripcion: `limpieza y mantenimiento de ${fmtN(Math.round(m))} m del cauce durante ${SUPUESTOS.anios_limpieza_cauce} ${SUPUESTOS.anios_limpieza_cauce === 1 ? 'año' : 'años'}`,
        costo_cop: m * C.limpieza_cauce_m_anio * SUPUESTOS.anios_limpieza_cauce,
        metros: Math.round(m),
        // Alternativa estructural que NO se elige por costo (se reporta en el costeo).
        canalizacion_cop: m * C.canalizacion_m,
      });
    } else if (tipo === 'incendio_forestal') {
      const ha = ((g.perimetroAlta_m ?? 0) * SUPUESTOS.ancho_franja_cortafuego_m) / 10000;
      obra.set(z, { descripcion: `franja cortafuego de ${String(Math.round(ha * 10) / 10).replace('.', ',')} ha (${SUPUESTOS.ancho_franja_cortafuego_m} m de ancho en el borde de amenaza alta)`, costo_cop: ha * C.cortafuego_ha, hectareas: ha });
    }
  }
  return { obra, C };
}

// ------------------------------------------------------------------ plan por zona
const MEDIDAS = ['reubicar', 'mitigar', 'vigilar', 'comunicar'];

export function planPorZona(items, geo, ev, obra, C) {
  const plan = [];
  for (const [id_zona, g] of geo) {
    const p = g.props;
    const xs = items.filter((i) => i.x.id_zona === id_zona);
    if (!xs.length && p.elemento !== 'zona') continue;
    const per = (arr) => arr.reduce((a, i) => a + i.x.num_personas, 0);
    const crit = xs.filter((i) => i.nivel === 'critico');
    const altosYCrit = xs.filter((i) => RANGO_NIVEL[i.nivel] >= 2);
    const medidas = MEDIDAS.map((m) => {
      const ys = xs.filter((i) => i.medida === m);
      let costo = ys.reduce((a, i) => a + i.costo_cop, 0);
      // La obra colectiva se carga a la medida que la ejecuta: mitigar (cauce) o vigilar (cortafuego).
      if (obra.has(id_zona) && m === (p.tipo_amenaza === 'incendio_forestal' ? 'vigilar' : 'mitigar')) costo += obra.get(id_zona).costo_cop;
      return { medida: m, inmuebles: ys.length, personas: per(ys), costo_cop: Math.round(costo) };
    // Una fila sin inmuebles se conserva si carga la obra colectiva: si la prueba R1M pasa a reubicar a
    // todos los candidatos a mitigar, la obra ya se simuló (protege al resto de la zona) y su costo no
    // puede desaparecer del total.
    }).filter((m) => m.inmuebles > 0 || m.costo_cop > 0);

    // Medida principal: la que cubre más personas entre los inmuebles en riesgo alto o crítico.
    const base = altosYCrit.length ? altosYCrit : xs;
    const porMedida = MEDIDAS.map((m) => ({ m, p: per(base.filter((i) => i.medida === m)), n: base.filter((i) => i.medida === m).length }));
    porMedida.sort((a, b) => b.p - a.p || b.n - a.n);
    let medida_principal = porMedida[0]?.p || porMedida[0]?.n ? porMedida[0].m : 'comunicar';
    // La medida principal depende del tipo de amenaza:
    //  - incendio forestal: vigilar (franja cortafuego + vigilancia), acompañado de comunicar;
    //  - deslizamiento: reubicar si al menos la mitad de los críticos son informales o están
    //    sin muro en pendiente ≥ 30 %;
    //  - inundación: la que cubre más personas en riesgo alto o crítico (normalmente mitigar).
    const critLadera = crit.filter((i) => i.x.tipo_ocupacion === 'Informal' || (!i.x.tiene_muro_contencion && (i.x.pendiente_terreno_pct ?? 0) >= 30)).length;
    let motivo_principal = 'es la que cubre más personas en riesgo alto o crítico';
    if (p.tipo_amenaza === 'incendio_forestal') {
      medida_principal = 'vigilar';
      motivo_principal = 'en incendio de cobertura vegetal la vivienda no se interviene: se controla la amenaza con franja cortafuego y vigilancia, y se comunica a todas las familias';
    } else if (p.tipo_amenaza === 'deslizamiento' && crit.length && critLadera / crit.length >= 0.5) {
      medida_principal = 'reubicar';
      motivo_principal = `${critLadera} de ${crit.length} críticos de la ladera son informales o están sin muro en pendiente ≥ 30 %: el riesgo no se resuelve con obras por vivienda`;
    } else if (p.tipo_amenaza === 'inundacion' && medida_principal === 'mitigar') {
      motivo_principal = 'en inundación la limpieza del cauce baja la amenaza de toda la zona y el mejoramiento baja la vulnerabilidad de cada vivienda';
    }

    // Comparación mitigar vs. reubicar para los inmuebles en riesgo alto o crítico.
    const hogaresAC = altosYCrit.reduce((a, i) => a + Math.max(1, i.x.num_hogares), 0);
    const costoReubicarTodos = hogaresAC * C.reubicacion_vivienda;
    const mitigables = altosYCrit.filter((i) => i.medida !== 'reubicar');
    const costoMitigar = (obra.get(id_zona)?.costo_cop ?? 0) + xs.filter((i) => i.medida === 'mitigar').reduce((a, i) => a + i.costo_cop, 0);
    const protegidosObra = obra.has(id_zona) ? xs.filter((i) => i.medida !== 'reubicar') : xs.filter((i) => i.medida === 'mitigar');
    const personasMitigar = per(protegidosObra);
    const personasReubicar = per(altosYCrit);
    const costeo = altosYCrit.length
      ? {
          inmuebles_alto_critico: altosYCrit.length,
          reubicar_todos_cop: Math.round(costoReubicarTodos),
          personas_reubicar: personasReubicar,
          mitigar_cop: Math.round(costoMitigar),
          personas_beneficiadas_mitigar: personasMitigar,
          costo_por_persona_reubicar_cop: personasReubicar ? Math.round(costoReubicarTodos / personasReubicar) : null,
          costo_por_persona_mitigar_cop: personasMitigar ? Math.round(costoMitigar / personasMitigar) : null,
          obra_colectiva: obra.get(id_zona)?.descripcion ?? null,
          alternativa_canalizacion_cop: obra.get(id_zona)?.canalizacion_cop != null ? Math.round(obra.get(id_zona).canalizacion_cop) : null,
          mas_eficiente: !personasMitigar || !costoMitigar ? 'reubicar' : costoMitigar / personasMitigar <= costoReubicarTodos / Math.max(1, personasReubicar) ? 'mitigar' : 'reubicar',
        }
      : null;

    const vulnCrit = {
      menores_5: crit.reduce((a, i) => a + i.x.menores_5, 0),
      adultos_mayores: crit.reduce((a, i) => a + i.x.adultos_mayores, 0),
      discapacidad: crit.reduce((a, i) => a + i.x.personas_discapacidad, 0),
    };
    const nEventos = ev.n.get(id_zona) ?? 0;
    plan.push({
      id_zona,
      nombre_zona: p.nombre_zona,
      tipo_amenaza: p.tipo_amenaza,
      localidad: p.localidad,
      barrios: String(p.barrios || '').split(',').map((s) => s.trim()).filter(Boolean),
      orden: 0,
      medida_principal,
      medidas,
      inmuebles: xs.length,
      personas: per(xs),
      criticos: crit.length,
      criticos_post: xs.filter((i) => i.nivel_post === 'critico').length,
      personas_vulnerables_criticas: vulnCrit,
      // Mismos grupos en los inmuebles que siguen en crítico después del plan (campo adicional).
      personas_vulnerables_criticas_post: {
        menores_5: xs.filter((i) => i.nivel_post === 'critico').reduce((a, i) => a + i.x.menores_5, 0),
        adultos_mayores: xs.filter((i) => i.nivel_post === 'critico').reduce((a, i) => a + i.x.adultos_mayores, 0),
        discapacidad: xs.filter((i) => i.nivel_post === 'critico').reduce((a, i) => a + i.x.personas_discapacidad, 0),
      },
      regla: '',
      costo_total_cop: medidas.reduce((a, m) => a + m.costo_cop, 0),
      umbral_lluvia_mm_h: p.umbral_lluvia_mm_h ?? null,
      // Alerta temprana (Decreto 1807 de 2014, art. 20: medida no estructural). No cambia el puntaje.
      alerta_temprana: p.umbral_lluvia_mm_h != null && p.umbral_lluvia_mm_h !== '' ? {
        umbral_lluvia_mm_h: Number(p.umbral_lluvia_mm_h),
        accion: `Si la lluvia llega a ${p.umbral_lluvia_mm_h} mm/h: activar vigilar (recorrido y visita a los ${xs.filter((i) => RANGO_NIVEL[i.nivel] >= 2).length} inmuebles en riesgo alto o crítico) y comunicar la alerta a las familias que aceptaron notificaciones.`,
        fuente: 'Decreto 1807 de 2014, art. 20',
      } : null,
      // Campos adicionales (no rompen el contrato)
      eventos_historicos: nEventos,
      altos: xs.filter((i) => i.nivel === 'alto').length,
      altos_post: xs.filter((i) => i.nivel_post === 'alto').length,
      puntaje_medio: Math.round((xs.reduce((a, i) => a + i.puntaje, 0) / Math.max(1, xs.length)) * 10) / 10,
      puntaje_medio_post: Math.round((xs.reduce((a, i) => a + i.puntaje_post, 0) / Math.max(1, xs.length)) * 10) / 10,
      construcciones_2026: xs.filter((i) => i.x.anio_construccion_aprox === 2026).length,
      costeo,
      _vuln: vulnCrit.menores_5 + vulnCrit.adultos_mayores + vulnCrit.discapacidad,
      _vulnAC: altosYCrit.reduce((a, i) => a + i.x.menores_5 + i.x.adultos_mayores + i.x.personas_discapacidad, 0),
      _obra: obra.get(id_zona),
      _motivo: motivo_principal,
      _critLadera: critLadera,
      _crit2026: xs.filter((i) => i.regla === 'R2' && i.nivel_post === 'critico').length,
      _critF: xs.filter((i) => i.regla === 'R3F' && i.nivel_post === 'critico').length,
    });
  }

  // Orden: 1) inmuebles críticos, 2) personas vulnerables en críticos, 3) personas vulnerables en
  // alto+crítico, 4) eventos históricos de la zona.
  plan.sort((a, b) => b.criticos - a.criticos || b._vuln - a._vuln || b._vulnAC - a._vulnAC || b.eventos_historicos - a.eventos_historicos);
  plan.forEach((z, i) => { z.orden = i + 1; });

  const nombre = { reubicar: 'Reubicar', mitigar: 'Mitigar', vigilar: 'Vigilar', comunicar: 'Comunicar' };
  for (const z of plan) {
    const m = Object.fromEntries(z.medidas.map((k) => [k.medida, k]));
    const partes = [];
    partes.push(`Orden ${z.orden} de ${plan.length}: ${z.criticos} inmuebles en riesgo crítico, ${z._vuln} personas vulnerables en ellos (menores de 5, adultos mayores o con discapacidad) y ${z.eventos_historicos} emergencias registradas en la zona desde 2015.`);
    partes.push(`Medida principal: ${nombre[z.medida_principal].toLowerCase()} (${z._motivo}).`);
    if (m.reubicar) partes.push(z.tipo_amenaza === 'deslizamiento'
      ? `Reubicar ${m.reubicar.inmuebles} inmuebles (${m.reubicar.personas} personas): riesgo crítico en ladera con ocupación informal o sin muro en pendiente ≥ 30 %.`
      : `Reubicar ${m.reubicar.inmuebles} inmuebles (${m.reubicar.personas} personas): riesgo crítico que no se reduce en el sitio (vivienda informal precaria, ocupación informal dentro de la ronda de 30 m del cauce, o críticos que con obra y mejoramiento seguirían en riesgo alto: riesgo alto no mitigable según SGC 2016 §6.3 y Decreto 1807 art. 18).`);
    if (m.mitigar && !m.mitigar.inmuebles && z._obra) partes.push(`Obra colectiva: ${z._obra.descripcion}. Ningún inmueble queda en mitigar (la prueba de mitigabilidad los pasó a reubicar), pero la obra baja la amenaza del resto de la zona y su costo se mantiene en el plan.`);
    else if (m.mitigar) partes.push(`Mitigar ${m.mitigar.inmuebles} inmuebles (${m.mitigar.personas} personas) en riesgo alto o crítico${z._obra ? ` con ${z._obra.descripcion}, que baja la amenaza de toda la zona,` : z.tipo_amenaza === 'deslizamiento' ? ' con muro de contención y drenaje por vivienda' : ''} y mejoramiento de las viviendas en mal estado.`);
    if (m.vigilar && z.tipo_amenaza === 'incendio_forestal') partes.push(`Vigilar ${m.vigilar.inmuebles} inmuebles (${m.vigilar.personas} personas)${z._obra ? ` con ${z._obra.descripcion}` : ''}, vigilancia en temporada seca y visita técnica${z.construcciones_2026 ? `; incluye ${z.construcciones_2026} ${z.construcciones_2026 === 1 ? 'construcción nueva' : 'construcciones nuevas'} de 2026 (control de ocupación)` : ''}.`);
    else if (m.vigilar) partes.push(`Vigilar ${m.vigilar.inmuebles} inmuebles: ${z.construcciones_2026 ? `${z.construcciones_2026} construcciones nuevas de 2026 (visita técnica y control de ocupación)` : ''}${z.construcciones_2026 && m.vigilar.inmuebles > z.construcciones_2026 ? ' y ' : ''}${m.vigilar.inmuebles > z.construcciones_2026 ? 'riesgo medio en amenaza alta (seguimiento)' : ''}.`);
    const crit2026 = z._crit2026;
    if (crit2026) partes.push(`Atención: ${crit2026} ${crit2026 === 1 ? 'construcción nueva sigue' : 'construcciones nuevas siguen'} en riesgo crítico mientras se vigila; la visita técnica debe definir si se reubica o se mitiga.`);
    if (z._critF) partes.push(`Atención: ${z._critF} ${z._critF === 1 ? 'vivienda sigue' : 'viviendas siguen'} en riesgo crítico con la franja cortafuego; si la visita técnica lo confirma, pasa a reubicación.`);
    if (m.comunicar) partes.push(`Comunicar a ${m.comunicar.inmuebles} inmuebles en riesgo medio o bajo (preparación y alertas).`);
    partes.push(`Meta: críticos de ${z.criticos} a ${z.criticos_post}; puntaje medio de ${String(z.puntaje_medio).replace('.', ',')} a ${String(z.puntaje_medio_post).replace('.', ',')}. Costo estimado: ${fmtCop(z.costo_total_cop)}.`);
    if (z.costeo) {
      const c = z.costeo;
      const intervencion = z.tipo_amenaza === 'incendio_forestal' ? 'la franja cortafuego cuesta' : 'mitigar cuesta';
      partes.push(`Costeo: reubicar a todos los inmuebles en riesgo alto o crítico (${c.inmuebles_alto_critico}) costaría ${fmtCop(c.reubicar_todos_cop)} (${fmtCop(c.costo_por_persona_reubicar_cop ?? 0)} por persona); ${intervencion} ${fmtCop(c.mitigar_cop)} y beneficia a ${c.personas_beneficiadas_mitigar} personas (${fmtCop(c.costo_por_persona_mitigar_cop ?? 0)} por persona). Más eficiente por persona: ${c.mas_eficiente === 'mitigar' && z.tipo_amenaza === 'incendio_forestal' ? 'la franja cortafuego' : c.mas_eficiente}.${z.tipo_amenaza === 'deslizamiento' && z.medida_principal === 'reubicar' ? ` Para los críticos, muro + drenaje + mejoramiento (${fmtCop(SUPUESTOS.metros_muro_por_vivienda * C.muro_m + SUPUESTOS.metros_drenaje_por_vivienda * C.drenaje_m + C.mejoramiento_vivienda)} por vivienda) es más barato que reubicar (${fmtCop(C.reubicacion_vivienda)} por hogar), pero en una ladera ocupada informalmente o empinada sin muro la obra individual no la estabiliza: por eso se reubica a los críticos y se mitiga a los altos.` : ''}${c.alternativa_canalizacion_cop ? ` Canalizar el cauce costaría ${fmtCop(c.alternativa_canalizacion_cop)}, ${String(Math.round((c.alternativa_canalizacion_cop / Math.max(1, c.reubicar_todos_cop)) * 10) / 10).replace('.', ',')} veces lo que cuesta reubicar a todos los inmuebles en riesgo alto o crítico: con estos costos de referencia no es costo-eficiente y el plan usa limpieza del cauce + mejoramiento.` : ''}`);
    }
    z.regla = partes.join(' ');
    delete z._vuln; delete z._vulnAC; delete z._obra; delete z._crit2026; delete z._motivo; delete z._critLadera; delete z._critF;
  }
  return plan;
}

// ------------------------------------------------------------------ indicadores
export function indicadores(items, calidad) {
  const conteo = (k) => Object.fromEntries(NIVELES.map((n) => {
    const ys = items.filter((i) => i[k] === n);
    return [n, { inmuebles: ys.length, personas: ys.reduce((a, i) => a + i.x.num_personas, 0) }];
  }));
  const crit = items.filter((i) => i.nivel === 'critico');
  const critPost = items.filter((i) => i.nivel_post === 'critico');
  const bajan = items.filter((i) => RANGO_NIVEL[i.nivel_post] < RANGO_NIVEL[i.nivel]);
  const sum = (arr, f) => arr.reduce((a, i) => a + f(i), 0);
  const antes = crit.length, despues = critPost.length;
  return {
    por_nivel: conteo('nivel'),
    por_nivel_post: conteo('nivel_post'),
    criticos_vulnerables: {
      menores_5: sum(crit, (i) => i.x.menores_5),
      adultos_mayores: sum(crit, (i) => i.x.adultos_mayores),
      discapacidad: sum(crit, (i) => i.x.personas_discapacidad),
    },
    // Efecto del plan sobre la población más vulnerable: los mismos grupos en los que siguen en crítico.
    criticos_vulnerables_post: {
      menores_5: sum(critPost, (i) => i.x.menores_5),
      adultos_mayores: sum(critPost, (i) => i.x.adultos_mayores),
      discapacidad: sum(critPost, (i) => i.x.personas_discapacidad),
    },
    meta: {
      criticos_antes: antes,
      criticos_despues: despues,
      personas_que_bajan: sum(bajan, (i) => i.x.num_personas),
      // Campos adicionales
      inmuebles_que_bajan: bajan.length,
      reduccion_criticos_pct: antes ? Math.round(((antes - despues) / antes) * 1000) / 10 : 0,
      personas_criticas_antes: sum(crit, (i) => i.x.num_personas),
      personas_criticas_despues: sum(critPost, (i) => i.x.num_personas),
      altos_y_criticos_antes: items.filter((i) => RANGO_NIVEL[i.nivel] >= 2).length,
      altos_y_criticos_despues: items.filter((i) => RANGO_NIVEL[i.nivel_post] >= 2).length,
      costo_total_cop: sum(items, (i) => i.costo_cop),
      descripcion: `Con el plan, los inmuebles en riesgo crítico pasan de ${antes} a ${despues} (−${antes ? Math.round(((antes - despues) / antes) * 100) : 0} %) y ${fmtN(sum(bajan, (i) => i.x.num_personas))} personas bajan al menos un nivel de riesgo.`,
    },
    calidad_datos: calidad,
  };
}

export { nivelDe };
