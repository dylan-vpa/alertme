// Documentos del plan: uno por zona y el plan territorial completo (todas las zonas en orden de prioridad).
import { AMENAZA, ICONO, MEDIDA, amenaza, chip, cop, documento, esc, fechaLarga, kpi, num, portada } from './estilo.js';

const PRIORIDAD = {
  'muy alta': { color: '#b91c1c', suave: '#fdecec' }, alta: { color: '#c2410c', suave: '#fef0e6' },
  media: { color: '#a16207', suave: '#fdf6dc' }, baja: { color: '#475569', suave: '#eef1f5' },
};
const PROCESO = {
  'Conocimiento del riesgo': { color: '#2563eb', nota: 'Saber qué pasa y dónde' },
  'Reducción del riesgo': { color: '#0f8f70', nota: 'Bajar el riesgo antes de que llueva' },
  'Manejo del desastre': { color: '#c2410c', nota: 'Avisar y responder a tiempo' },
};

const CSS = `
.accion{display:grid;grid-template-columns:31mm 1fr;gap:4mm;padding:3.2mm 0;border-top:.2mm solid #e6ebf2;break-inside:avoid}
.accion:first-child{border-top:0}
.accion .cuando{font-size:7.8pt;color:#5b6b82;line-height:1.35}
.accion .cuando b{display:block;color:#0d1b2e;font-size:8.2pt;font-weight:600}
.accion .que{font-size:9.2pt;line-height:1.45}
.meta{display:flex;flex-wrap:wrap;gap:1mm 5mm;margin-top:1.6mm;font-size:7.8pt;color:#5b6b82}
.meta b{color:#33465f;font-weight:600}
.proceso{border:.25mm solid #dfe5ee;border-radius:3.2mm;margin-top:3.5mm;overflow:hidden}
.proceso>header{display:flex;align-items:baseline;gap:3mm;padding:2.4mm 4mm;background:#f4f7fa;border-bottom:.25mm solid #e6ebf2;break-after:avoid}
.proceso>header b{font-size:9.6pt;font-weight:650}
.proceso>header span{font-size:7.8pt;color:#6a7b93}
.proceso>header i{width:2.4mm;height:2.4mm;border-radius:50%;align-self:center}
.proceso .cuerpo{padding:0 4mm}
.antes{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:3mm;font-size:8.6pt;margin-top:1.6mm}
.antes .barra{height:3mm}
.vul{display:grid;grid-template-columns:repeat(3,1fr);gap:2.5mm;margin-top:3mm}
.vul div{background:#fff;border:.25mm solid #e6ebf2;border-radius:2.4mm;padding:2.2mm 2.6mm}
.vul b{display:block;font-size:13pt;font-weight:650;line-height:1.1}
.vul span{font-size:7.4pt;color:#5b6b82;line-height:1.25;display:block}
.regla{border-left:1mm solid var(--tono);background:var(--suave);border-radius:0 3mm 3mm 0;padding:2.6mm 4.4mm 3.4mm;font-size:8.7pt;color:#33465f;line-height:1.5;list-style:none}
.regla li{margin-top:1.5mm;break-inside:avoid}
.regla li b{color:#0d1b2e;font-weight:600}
.regla li:first-child{font-size:9.4pt;color:#0d1b2e}
.encabezado-zona{display:flex;align-items:flex-start;gap:4mm;border-bottom:.5mm solid #0d1b2e;padding-bottom:3.5mm}
.encabezado-zona .orden{font-size:26pt;font-weight:650;line-height:.95;letter-spacing:-.03em;color:var(--tono)}
.encabezado-zona h1{font-size:17pt;margin:0;max-width:none}
.encabezado-zona .sub{margin-top:1mm}
.fila-kpi{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm;margin-top:4mm}
.fila-kpi .kpi{box-shadow:none}
.meses{display:flex;align-items:flex-end;gap:1.6mm;height:30mm;margin-top:3mm}
.meses div{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:1mm;height:100%;font-size:7pt;color:#6a7b93}
.meses i{display:block;width:100%;border-radius:1.2mm 1.2mm 0 0;background:#c9d3e0}
.meses .pico i{background:#b91c1c}
.meses .pico{color:#0d1b2e;font-weight:600}
.meses b{font-size:7.4pt;font-weight:600;color:#33465f}
.cal{display:grid;grid-template-columns:1fr 1fr;gap:3mm;margin-top:4mm}
.cal div{border:.25mm solid #dfe5ee;border-radius:3mm;padding:3mm 3.6mm;break-inside:avoid}
.cal b{display:block;font-size:8.8pt;font-weight:650;margin-bottom:.6mm}
.cal span{font-size:8.4pt;color:#33465f}
`;

/** La regla llega como un párrafo largo: se parte en frases y se resalta con qué empieza cada una. */
const INICIOS = 'Medida principal|Reubicar|Mitigar|Vigilar|Comunicar|Atención|Meta|Costo estimado|Costeo|Más eficiente por persona|Canalizar';
function frases(s) {
  return String(s ?? '').replace(/^Orden \d+ de \d+:\s*/, '').split(new RegExp(`(?<=[.)])\\s+(?=(?:${INICIOS})\\b)`))
    .map((f) => {
      const m = f.match(new RegExp(`^(${INICIOS})(:?)\\s*([\\s\\S]*)$`));
      return `<li>${m ? `<b>${esc(m[1])}${m[2]}</b> ${esc(m[3])}` : esc(f.charAt(0).toUpperCase() + f.slice(1))}</li>`;
    }).join('');
}

/** Cuerpo de una zona (sin portada): cifras, escenario, medidas, acciones y regla. */
function cuerpoZona(z, t, total) {
  const a = amenaza(z.tipo_amenaza), p = t?.proyeccion ?? {}, v = z.personas_vulnerables_criticas ?? {};
  const maxCosto = Math.max(1, ...z.medidas.map((m) => m.costo_cop));
  const grupos = Object.keys(PROCESO).map((k) => [k, (t?.acciones ?? []).filter((x) => x.proceso === k)]).filter(([, l]) => l.length);
  return `
<section class="px">
  <h2><span class="n">1</span>Qué puede pasar</h2>
  <div class="dos">
    <div>
      <p class="txt">${esc(t?.escenario ?? '')}</p>
      ${t?.datos_abiertos?.texto ? `<div class="caja" style="margin-top:4mm"><h3>Entorno real (datos abiertos de Barranquilla)</h3>${t.datos_abiertos.texto.split('\n').map((l) => `<p class="txt" style="margin:1mm 0">${esc(l)}</p>`).join('')}</div>` : ''}
      <div class="caja suave" style="margin-top:4mm">
        <h3>Inmuebles en riesgo crítico: antes y después del plan</h3>
        <div class="antes"><span>Hoy</span><div class="barra"><i style="width:100%;background:#b91c1c"></i></div><b>${num(z.criticos)}</b></div>
        <div class="antes"><span>Con el plan</span><div class="barra"><i style="width:${Math.max(z.criticos ? (z.criticos_post / z.criticos) * 100 : 0, z.criticos_post ? 3 : 0)}%;background:#0f8f70"></i></div><b>${num(z.criticos_post)}</b></div>
        <div class="vul">
          <div><b>${num(v.menores_5)}</b><span>menores de 5 años en viviendas críticas</span></div>
          <div><b>${num(v.adultos_mayores)}</b><span>adultos mayores en viviendas críticas</span></div>
          <div><b>${num(v.discapacidad)}</b><span>personas con discapacidad en viviendas críticas</span></div>
        </div>
      </div>
    </div>
    <div class="caja">
      <h3 style="margin-bottom:1.5mm">La zona en cifras</h3>
      <div class="dato"><span>Inmuebles</span><b>${num(z.inmuebles)}</b></div>
      <div class="dato"><span>Personas</span><b>${num(z.personas)}</b></div>
      <div class="dato"><span>Viviendas en riesgo alto</span><b>${num(p.viviendas_alto)}</b></div>
      <div class="dato"><span>Viviendas en riesgo sin visita</span><b>${num(p.viviendas_sin_visita)}</b></div>
      <div class="dato"><span>Hogares que aceptaron alertas</span><b>${num(p.hogares_con_consentimiento)} de ${num(p.hogares)}</b></div>
      <div class="dato"><span>Emergencias registradas</span><b>${num(p.emergencias_historicas)}</b></div>
      <div class="dato"><span>Emergencias por año</span><b>${num(p.emergencias_por_anio)}</b></div>
      <div class="dato"><span>Personas afectadas por año</span><b>${num(p.personas_afectadas_por_anio)}</b></div>
      ${z.umbral_lluvia_mm_h != null ? `<div class="dato"><span>Umbral de alerta por lluvia</span><b>${num(z.umbral_lluvia_mm_h)} mm/h</b></div>` : ''}
      ${p.lluvia?.max_mm_h != null ? `<div class="dato"><span>Lluvia máxima registrada</span><b>${num(p.lluvia.max_mm_h)} mm/h</b></div>` : ''}
    </div>
  </div>

  <h2><span class="n">2</span>Medidas y costo</h2>
  <table class="evitar">
    <thead><tr><th>Medida</th><th class="d">Inmuebles</th><th class="d">Personas</th><th class="d">Costo</th><th style="width:34mm">Peso en el costo</th></tr></thead>
    <tbody>${z.medidas.map((m) => `<tr><td><span class="punto" style="background:${MEDIDA[m.medida]?.color ?? '#5b6b82'}"></span><b>${esc(MEDIDA[m.medida]?.nombre ?? m.medida)}</b></td><td class="d">${num(m.inmuebles)}</td><td class="d">${num(m.personas)}</td><td class="d">${m.costo_cop ? cop(m.costo_cop) : 'Sin costo'}</td><td><div class="barra"><i style="width:${(m.costo_cop / maxCosto) * 100}%;background:${MEDIDA[m.medida]?.color ?? '#5b6b82'}"></i></div></td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td><td class="d">${num(z.inmuebles)}</td><td class="d">${num(z.personas)}</td><td class="d">${cop(z.costo_total_cop)}</td><td></td></tr></tfoot>
  </table>

  ${grupos.length ? `<h2><span class="n">3</span>Plan de acción</h2>
  <p class="sub" style="margin-top:-1.5mm">Ordenado por los tres procesos de la gestión del riesgo (Ley 1523 de 2012).</p>
  ${grupos.map(([k, lista]) => `<div class="proceso"><header><i style="background:${PROCESO[k].color}"></i><b>${esc(k)}</b><span>${esc(PROCESO[k].nota)}</span></header><div class="cuerpo">
    ${lista.map((x) => `<div class="accion"><div class="cuando"><b>${esc(x.horizonte.replace(/\s*\(.*\)$/, ''))}</b>${esc((x.horizonte.match(/\((.*)\)$/) ?? [])[1] ?? '')}</div>
      <div><div class="que">${esc(x.accion)}</div><div class="meta"><span><b>Responsable:</b> ${esc(x.responsable)}</span><span><b>Meta:</b> ${esc(x.meta)}</span><span><b>Indicador:</b> ${esc(x.indicador)}</span>${x.costo_cop ? `<span><b>Costo:</b> ${cop(x.costo_cop)}</span>` : ''}</div></div></div>`).join('')}
  </div></div>`).join('')}` : ''}

  <h2><span class="n">${grupos.length ? 4 : 3}</span>Por qué este orden y estas medidas</h2>
  <ul class="regla" style="--tono:${a.color};--suave:${a.suave}">${frases(z.regla)}</ul>
</section>`;
}

const notaFinal = (plan) => `<section class="px" style="margin-top:8mm"><div class="nota evitar"><b>Fuentes.</b> ${(plan.fuentes ?? []).map((f) => esc(f.titulo)).join(' · ')}<br>${esc(plan.nota ?? '')} Demo con datos sintéticos; propuesta para la Alcaldía de Barranquilla, no es un documento oficial.</div></section>`;

const tiles = (z, t) => [
  kpi(`${num(t?.proyeccion?.probabilidad_proximo_anio_pct)} <small>%</small>`, 'Probabilidad de emergencia en el próximo año'),
  kpi(num(t?.proyeccion?.personas_en_riesgo), 'Personas en riesgo crítico o alto'),
  kpi(`${num(z.criticos)} <small>→ ${num(z.criticos_post)}</small>`, 'Inmuebles críticos, hoy y con el plan'),
  kpi(cop(z.costo_total_cop).replace(' millones', ' <small>millones</small>'), 'Costo estimado del plan'),
].join('');

/** Plan de una zona. `plan` es el plan territorial (server/datos/territorial.js). */
export function htmlPlanZona(datos, plan, idZona, { imprimir = false } = {}) {
  const z = datos.plan.find((x) => x.id_zona === idZona);
  if (!z) return null;
  const t = plan.zonas.find((x) => x.id_zona === idZona), a = amenaza(z.tipo_amenaza);
  const cuerpo = portada({
    tipo: 'Plan de prevención y acción', titulo: z.nombre_zona, tono: a.color, derecha: `${esc(fechaLarga())}<br>Zona ${esc(z.id_zona)}`,
    bajada: `Qué puede pasar en la zona, a quién cubre el plan, qué se hace, quién responde y cuánto cuesta.`,
    chips: [
      chip(`Prioridad ${z.orden} de ${datos.plan.length}${t ? ` · ${t.prioridad}` : ''}`, { fuerte: true }),
      chip(a.nombre, { icono: ICONO[z.tipo_amenaza] ?? '' }), chip(z.localidad, { icono: ICONO.ubicacion }),
      chip(z.barrios.join(', '), { icono: ICONO.casa }), chip(`Medida principal: ${MEDIDA[z.medida_principal]?.nombre ?? z.medida_principal}`),
    ],
  }) + `<div class="px"><div class="kpis">${tiles(z, t)}</div></div>` + cuerpoZona(z, t, datos.plan.length) + notaFinal(plan);
  return documento({ titulo: `Plan de prevención · ${z.nombre_zona}`, pie: `AlertMe · Plan de prevención y acción · ${z.nombre_zona} (${z.id_zona})`, cuerpo, css: CSS, imprimir });
}

/** Plan territorial completo: resumen de ciudad, temporadas, tabla de prioridad y una sección por zona. */
export function htmlPlanGeneral(datos, plan, { imprimir = false } = {}) {
  const T = plan.totales, max = Math.max(1, ...plan.temporadas.por_mes.map((m) => m.eventos));
  const porId = new Map(datos.plan.map((z) => [z.id_zona, z]));
  const zonas = plan.zonas.map((t) => [porId.get(t.id_zona), t]).filter(([z]) => z);
  const crit = zonas.reduce((s, [z]) => ({ a: s.a + z.criticos, d: s.d + z.criticos_post }), { a: 0, d: 0 });
  const cuerpo = portada({
    tipo: 'Plan de prevención y acción territorial', titulo: 'Barranquilla se prepara antes de que llueva', derecha: `${esc(fechaLarga())}<br>${zonas.length} zonas de amenaza`,
    bajada: 'Proyección de emergencias, calendario de temporadas y plan de acción para cada zona, en orden de prioridad.',
    chips: [chip(`Histórico ${plan.periodo_historico.desde}–${plan.periodo_historico.hasta}`, { icono: ICONO.calendario, fuerte: true }),
      ...Object.entries(AMENAZA).map(([k, a]) => chip(`${zonas.filter(([z]) => z.tipo_amenaza === k).length} de ${a.nombre.toLowerCase()}`, { icono: ICONO[k] }))],
  }) + `<div class="px"><div class="kpis">${[
    kpi(num(T.emergencias_esperadas_anio), 'Emergencias esperadas en un año'),
    kpi(num(T.personas_en_riesgo), 'Personas en riesgo crítico o alto'),
    kpi(`${num(crit.a)} <small>→ ${num(crit.d)}</small>`, 'Inmuebles críticos, hoy y con el plan'),
    kpi(cop(T.costo_total_cop).replace(' millones', ' <small>millones</small>'), 'Costo estimado del plan'),
  ].join('')}</div></div>
<section class="px">
  <h2><span class="n">1</span>Resumen</h2>
  <p class="txt">${esc(plan.resumen)}</p>
  <h2><span class="n">2</span>Cuándo pasa</h2>
  <div class="caja evitar">
    <h3>Emergencias por mes, ${plan.periodo_historico.desde}–${plan.periodo_historico.hasta}</h3>
    <div class="meses">${plan.temporadas.por_mes.map((m) => `<div class="${plan.temporadas.meses_criticos.includes(m.mes) ? 'pico' : ''}"><b>${m.eventos || ''}</b><i style="height:${Math.max((m.eventos / max) * 100, 2)}%"></i>${esc(m.mes.slice(0, 3))}</div>`).join('')}</div>
    <p class="sub" style="margin-top:2.5mm">En rojo, los meses con más emergencias: ${esc(plan.temporadas.meses_criticos.join(', '))}.</p>
  </div>
  <div class="cal">${plan.calendario.map((c) => `<div><b>${esc(c.cuando)}</b><span>${esc(c.que)}</span></div>`).join('')}</div>
  <h2 class="salto" style="margin-top:0"><span class="n">3</span>Zonas en orden de prioridad</h2>
  <table>
    <thead><tr><th>#</th><th>Zona</th><th>Prioridad</th><th class="d">Prob. en un año</th><th class="d">Críticos</th><th class="d">Personas en riesgo</th><th class="d">Costo</th></tr></thead>
    <tbody>${zonas.map(([z, t], i) => { const a = amenaza(z.tipo_amenaza), pr = PRIORIDAD[t.prioridad] ?? PRIORIDAD.baja; return `<tr><td><b>${i + 1}</b></td><td><span class="punto" style="background:${a.color}"></span><b>${esc(z.nombre_zona)}</b><div class="sub" style="padding-left:4.2mm">${esc(a.nombre)} · ${esc(z.barrios.join(', '))}</div></td><td><span class="pill" style="color:${pr.color};background:${pr.suave}">${esc(t.prioridad)}</span></td><td class="d">${num(t.proyeccion.probabilidad_proximo_anio_pct)} %</td><td class="d">${num(z.criticos)} → ${num(z.criticos_post)}</td><td class="d">${num(t.proyeccion.personas_en_riesgo)}</td><td class="d">${cop(z.costo_total_cop)}</td></tr>`; }).join('')}</tbody>
    <tfoot><tr><td></td><td>Total</td><td></td><td class="d">${num(T.emergencias_esperadas_anio)} al año</td><td class="d">${num(crit.a)} → ${num(crit.d)}</td><td class="d">${num(T.personas_en_riesgo)}</td><td class="d">${cop(T.costo_total_cop)}</td></tr></tfoot>
  </table>
</section>
${zonas.map(([z, t], i) => { const a = amenaza(z.tipo_amenaza); return `<div class="salto"></div><section class="px"><div class="encabezado-zona" style="--tono:${a.color}"><div class="orden">${String(i + 1).padStart(2, '0')}</div><div><h1>${esc(z.nombre_zona)}</h1><div class="sub">${esc(a.nombre)} · ${esc(z.localidad)} · ${esc(z.barrios.join(', '))} · Zona ${esc(z.id_zona)} · Prioridad ${esc(t.prioridad)}</div></div></div><div class="fila-kpi">${tiles(z, t)}</div></section>${cuerpoZona(z, t, datos.plan.length)}`; }).join('')}
${notaFinal(plan)}`;
  return documento({ titulo: 'Plan de prevención y acción territorial', pie: 'AlertMe · Plan de prevención y acción territorial · Barranquilla', cuerpo, css: CSS, imprimir });
}
