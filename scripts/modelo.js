// Ejecuta la limpieza y el modelo, exporta los entregables a data/derivados/ y muestra un resumen.
//   node scripts/modelo.js
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargarTodo } from '../server/datos/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data/derivados');

const celda = (v) => {
  if (v == null) return '';
  const s = Array.isArray(v) ? v.join('; ') : String(v);
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csv = (filas, cols) => [cols.join(','), ...filas.map((f) => cols.map((c) => celda(f[c])).join(','))].join('\n') + '\n';

const d = await cargarTodo();
await fs.mkdir(OUT, { recursive: true });

// Entregable obligatorio: id_inmueble, puntaje, nivel, posicion
await fs.writeFile(path.join(OUT, 'resultados_riesgo.csv'), csv(d.inmuebles, ['id_inmueble', 'puntaje', 'nivel', 'posicion']));

// Detalle extendido (útil para revisión)
const detalle = d.inmuebles.map((x) => ({
  ...x,
  amenaza: x.componentes.amenaza, vuln_fisica: x.componentes.vuln_fisica, vuln_social: x.componentes.vuln_social, exposicion: x.componentes.exposicion,
  principales_factores: x.contribuciones.slice(0, 3).map((c) => `${c.etiqueta} (+${c.aporte})`),
}));
await fs.writeFile(path.join(OUT, 'resultados_riesgo_detalle.csv'), csv(detalle, [
  'posicion', 'id_inmueble', 'barrio', 'localidad', 'id_zona', 'tipo_amenaza', 'nivel_amenaza', 'puntaje', 'nivel',
  'amenaza', 'vuln_fisica', 'vuln_social', 'exposicion', 'principales_factores', 'medida', 'regla_medida', 'puntaje_post', 'nivel_post',
  'costo_medida_cop', 'num_personas', 'menores_5', 'adultos_mayores', 'personas_discapacidad', 'alertas_calidad',
]));

const plan = d.plan.map((z) => {
  const m = Object.fromEntries(z.medidas.map((k) => [k.medida, k]));
  return {
    ...z,
    barrios: z.barrios,
    reubicar_inmuebles: m.reubicar?.inmuebles ?? 0, mitigar_inmuebles: m.mitigar?.inmuebles ?? 0,
    vigilar_inmuebles: m.vigilar?.inmuebles ?? 0, comunicar_inmuebles: m.comunicar?.inmuebles ?? 0,
    menores_5_criticos: z.personas_vulnerables_criticas.menores_5,
    adultos_mayores_criticos: z.personas_vulnerables_criticas.adultos_mayores,
    discapacidad_criticos: z.personas_vulnerables_criticas.discapacidad,
    menores_5_criticos_post: z.personas_vulnerables_criticas_post.menores_5,
    adultos_mayores_criticos_post: z.personas_vulnerables_criticas_post.adultos_mayores,
    discapacidad_criticos_post: z.personas_vulnerables_criticas_post.discapacidad,
    costo_reubicar_todos_cop: z.costeo?.reubicar_todos_cop ?? '', costo_mitigar_cop: z.costeo?.mitigar_cop ?? '',
    mas_eficiente: z.costeo?.mas_eficiente ?? '',
  };
});
await fs.writeFile(path.join(OUT, 'plan_por_zona.csv'), csv(plan, [
  'orden', 'id_zona', 'nombre_zona', 'tipo_amenaza', 'localidad', 'barrios', 'medida_principal', 'inmuebles', 'personas',
  'criticos', 'criticos_post', 'altos', 'altos_post', 'menores_5_criticos', 'adultos_mayores_criticos', 'discapacidad_criticos', 'menores_5_criticos_post', 'adultos_mayores_criticos_post', 'discapacidad_criticos_post',
  'eventos_historicos', 'construcciones_2026', 'reubicar_inmuebles', 'mitigar_inmuebles', 'vigilar_inmuebles', 'comunicar_inmuebles',
  'costo_total_cop', 'costo_reubicar_todos_cop', 'costo_mitigar_cop', 'mas_eficiente', 'umbral_lluvia_mm_h', 'regla',
]));
await fs.writeFile(path.join(OUT, 'indicadores.json'), JSON.stringify(d.indicadores, null, 2));
// Registro de calidad: cada corrección, imputación, exclusión o marca (nada se borra en silencio).
await fs.writeFile(path.join(OUT, 'registro_calidad.csv'), csv(d.calidad.registro, ['tabla', 'id_registro', 'regla', 'campo', 'valor_original', 'valor_corregido', 'accion', 'motivo']));
await fs.writeFile(path.join(OUT, 'calidad.json'), JSON.stringify((({ registro, ...r }) => r)(d.calidad), null, 2)); // eslint-disable-line no-unused-vars

// ---------------- resumen en consola
const I = d.indicadores;
const cop = (n) => `$${Math.round(n / 1e6).toLocaleString('es-CO')} M`;
console.log('\n== Calidad de datos ==');
for (const c of I.calidad_datos) console.log(`  ${String(c.filas).padStart(4)}  ${c.regla}`);
const Q = d.calidad;
console.log(`
   Validación: ${Q.hallazgos} hallazgos (${Q.corregidos} corregidos, ${Q.imputados} imputados, ${Q.excluidos} excluidos, ${Q.marcados} marcados); confiabilidad global ${Q.confiabilidad_global_pct} %`);
if (Q.impacto?.sin_validar) {
  const [a, b] = [Q.impacto.sin_validar, Q.impacto.validado];
  console.log(`   Sin validar → validado: inmuebles ${a.inmuebles} → ${b.inmuebles}; críticos ${a.criticos} → ${b.criticos}; meta ${a.criticos}→${a.criticos_despues_del_plan} vs ${b.criticos}→${b.criticos_despues_del_plan}; costo ${cop(a.costo_total_cop)} → ${cop(b.costo_total_cop)}`);
}
console.log('\n== Nivel (antes → después) ==');
for (const n of ['critico', 'alto', 'medio', 'bajo']) console.log(`  ${n.padEnd(8)} ${String(I.por_nivel[n].inmuebles).padStart(4)} inm / ${String(I.por_nivel[n].personas).padStart(4)} pers  →  ${String(I.por_nivel_post[n].inmuebles).padStart(4)} inm / ${String(I.por_nivel_post[n].personas).padStart(4)} pers`);
const med = {};
for (const x of d.inmuebles) med[x.medida] = (med[x.medida] ?? 0) + 1;
console.log('\n== Medidas ==', med);
const reg = {};
for (const x of d.inmuebles) reg[x.regla_medida] = (reg[x.regla_medida] ?? 0) + 1;
console.log('   por regla', reg);
console.log('\n== Meta ==', I.meta);
console.log('   críticos vulnerables', I.criticos_vulnerables);
console.log('\n== Plan por zona ==');
for (const z of d.plan) console.log(`  ${String(z.orden).padStart(2)} ${z.id_zona} ${z.medida_principal.padEnd(9)} inm ${String(z.inmuebles).padStart(3)} crit ${String(z.criticos).padStart(2)}→${String(z.criticos_post).padStart(2)} vuln ${z.personas_vulnerables_criticas.menores_5 + z.personas_vulnerables_criticas.adultos_mayores + z.personas_vulnerables_criticas.discapacidad} ev ${z.eventos_historicos} costo ${cop(z.costo_total_cop)} | mitigar ${z.costeo ? cop(z.costeo.mitigar_cop) : '-'} vs reubicar ${z.costeo ? cop(z.costeo.reubicar_todos_cop) : '-'} → ${z.costeo?.mas_eficiente ?? '-'}`);
console.log(`\nArchivos en ${path.relative(ROOT, OUT)}: resultados_riesgo.csv, resultados_riesgo_detalle.csv, plan_por_zona.csv, indicadores.json, registro_calidad.csv, calidad.json`);
