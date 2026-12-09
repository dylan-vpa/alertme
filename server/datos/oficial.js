// Capa oficial de riesgo (categorías alto no mitigable / alto mitigable / medio / bajo).
// Fuentes:
//  - Decreto 1807 de 2014 (compilado en el Decreto 1077 de 2015), arts. 8–10 y 18: amenaza,
//    vulnerabilidad y riesgo se categorizan en alto, medio y bajo; en riesgo alto se decide si
//    es mitigable. https://normas.cra.gov.co/Gestor/Docs/decreto_1807_2014.htm
//  - SGC (2016), Guía metodológica para estudios de amenaza, vulnerabilidad y riesgo por
//    movimientos en masa, escala detallada, Tabla 4-10 (fragilidad por tipología: F 1,0 · E 0,9 ·
//    D 0,7 · C 0,5 · B 0,3), Tabla 4-11 (altura) y Tabla 4-12 (conservación), ec. 4-4
//    (Se = 1 − Π(1 − Si)) y §6.3 (mitigabilidad).
//    https://libros.sgc.gov.co/index.php/editorial/catalog/download/32/19/242?inline=1
//  - Protocolo MinAmbiente 2014, matriz amenaza × vulnerabilidad aplicada en el POMCA
//    Mallorquín (CRA, 2025), Tabla 6.2.
//    https://www.crautonoma.gov.co/documentos/pomcas/mallorquin/diagnostico/03%20RIESGOS.pdf
// Supuestos nuestros (no están en la fuente): el mapeo de material a tipología, los valores de
// conservación para Regular/Malo, los cortes de fragilidad 0,9 / 0,7 y no usar la edad
// (con los datos del sample satura el índice).

export const FUENTES_OFICIALES = [
  { id: 'dec1807', nombre: 'Decreto 1807 de 2014 (Decreto 1077 de 2015)', url: 'https://normas.cra.gov.co/Gestor/Docs/decreto_1807_2014.htm', aplica: 'Categorías alto/medio/bajo; mitigable o no mitigable (art. 18); alertas tempranas como medida no estructural (art. 20).' },
  { id: 'sgc2016', nombre: 'SGC 2016, guía de movimientos en masa (escala detallada)', url: 'https://libros.sgc.gov.co/index.php/editorial/catalog/download/32/19/242?inline=1', aplica: 'Fragilidad por tipología (Tablas 4-10 a 4-12, ec. 4-4) y prueba de mitigabilidad (§6.3).' },
  { id: 'minambiente2014', nombre: 'Protocolo MinAmbiente 2014, POMCA Mallorquín (CRA 2025)', url: 'https://www.crautonoma.gov.co/documentos/pomcas/mallorquin/diagnostico/03%20RIESGOS.pdf', aplica: 'Matriz amenaza × vulnerabilidad (Tabla 6.2).' },
];

// Tabla 4-10 SGC. Mapeo material → tipología: supuesto nuestro.
const STIP = { F: 1, E: 0.9, D: 0.7, C: 0.5, B: 0.3 };
export function tipologia(x) {
  const m = x.material_calculo;
  if (m === 'Materiales recuperados') return 'F';
  if (m === 'Madera' || m === 'Bahareque') return 'E';
  if (m === 'Mixto') return 'D';
  return x.tipo_ocupacion === 'Informal' ? 'D' : 'B';
}
const SCON = { Bueno: 0.05, Regular: 0.25, Malo: 0.75 }; // Tabla 4-12; Regular/Malo: supuesto

/** Fragilidad de la edificación (SGC ec. 4-4, sin el término de edad). */
export function fragilidad(x) {
  const t = tipologia(x);
  const n = x.num_pisos || 1;
  const salt = (['E', 'F'].includes(t) && n >= 2) ? 0.9 : (t === 'D' && n >= 4) ? 0.9 : (t === 'D' && n >= 2) ? 0.6 : 0.05; // Tabla 4-11
  return 1 - (1 - STIP[t]) * (1 - salt) * (1 - (SCON[x.estado_calculo] ?? 0.25));
}
const catV = (s) => (s >= 0.9 ? 'alta' : s >= 0.7 ? 'media' : 'baja');
const MATRIZ = { alta: { alta: 'alto', media: 'alto', baja: 'medio' }, media: { alta: 'alto', media: 'medio', baja: 'bajo' }, baja: { alta: 'medio', media: 'medio', baja: 'bajo' } };

/** Categoría oficial. "No mitigable" = el plan lo reubica (reglas R1, R1L y prueba R1M). */
export function categoriaOficial(x, medida) {
  const se = fragilidad(x);
  const r = MATRIZ[x.nivel_amenaza]?.[catV(se)] ?? 'bajo';
  const categoria = r === 'alto' ? (medida === 'reubicar' ? 'alto_no_mitigable' : 'alto_mitigable') : r;
  return { categoria, fragilidad: Math.round(se * 100) / 100, vulnerabilidad_oficial: catV(se) };
}
