// Ficha para la familia: una hoja en lenguaje sencillo para entregar en la visita.
// No lleva nombres, teléfonos ni dirección: solo el barrio, el código de la vivienda y qué hacer.
import { ICONO, NIVEL, amenaza, chip, documento, esc, fechaLarga, portada } from './estilo.js';

const FRASE = {
  critico: 'Su vivienda está en riesgo muy alto. Hay que actuar pronto.',
  alto: 'Su vivienda está en riesgo alto. Conviene prepararse desde ya.',
  medio: 'Su vivienda está en riesgo medio. Esté atento a las alertas de lluvia.',
  bajo: 'Su vivienda está en riesgo bajo. Mantenga las precauciones de siempre.',
};
const ALCALDIA = {
  reubicar: 'Buscar con su familia una vivienda segura fuera de la zona de amenaza.',
  mitigar: 'Hacer obras para proteger la vivienda y su entorno.',
  vigilar: 'Visitar la vivienda cada cierto tiempo y revisar cómo sigue.',
  comunicar: 'Mantener informada a su familia y avisarle a tiempo.',
};
const GUIA = {
  inundacion: {
    antes: ['Suba del piso documentos, aparatos y cosas de valor.', 'No bote basura al arroyo ni al caño.', 'Conozca el camino a una zona alta y segura.'],
    durante: ['Aléjese del arroyo y no cruce calles con corriente.', 'Si el agua entra, corte la luz y suba a un lugar alto.', 'Saque primero a niños, adultos mayores y personas con discapacidad.'],
    despues: ['No regrese hasta que las autoridades lo indiquen.', 'No toque cables ni aparatos mojados.', 'Hierva el agua antes de tomarla.'],
  },
  deslizamiento: {
    antes: ['Avise si ve grietas, puertas que se traban o postes inclinados.', 'No haga cortes ni rellenos en la ladera.', 'Lleve el agua lluvia a un desagüe, lejos de la casa.'],
    durante: ['Si la tierra suena o se mueve, salga de inmediato.', 'Aléjese de la ladera y no regrese por sus cosas.', 'Avise a sus vecinos y llame al 123.'],
    despues: ['No vuelva a la vivienda sin revisión técnica.', 'Manténgase lejos de la zona que se movió.', 'Informe grietas nuevas a Gestión del Riesgo.'],
  },
  incendio_forestal: {
    antes: ['Mantenga limpio de maleza y basura el borde de la casa.', 'No haga quemas ni deje vidrios o colillas en el monte.', 'Tenga a mano agua y un trapo para cubrirse la boca.'],
    durante: ['Salga en contra del humo, hacia un lugar despejado.', 'Cierre puertas y ventanas al salir.', 'Llame al 123 o a Bomberos al 119.'],
    despues: ['No regrese hasta que Bomberos lo autorice.', 'Revise que no queden brasas cerca de la casa.', 'Si respiró humo, busque atención médica.'],
  },
};
const KIT = ['Documentos en bolsa plástica', 'Agua para un día', 'Linterna y pilas', 'Medicamentos de la familia', 'Cargador y teléfono', 'Pito o silbato'];

const CSS = `
@page{margin:12mm 0 13mm}
@page:first{margin-top:0}
body{font-size:10.2pt}
.portada{padding:9mm 15mm 8mm}
.portada h1{font-size:23pt;margin-top:6mm}
.portada .chips{margin-top:4mm}
.nivel{display:grid;grid-template-columns:44mm 1fr;border-radius:4mm;overflow:hidden;margin-top:5mm;border:.4mm solid var(--c)}
.nivel .izq{background:var(--c);color:#fff;padding:3.6mm 4mm;display:flex;flex-direction:column;justify-content:center}
.nivel .izq span{font-size:8pt;letter-spacing:.08em;text-transform:uppercase;opacity:.85}
.nivel .izq b{font-size:20pt;line-height:1.05;font-weight:650;letter-spacing:-.02em}
.escala{display:flex;gap:1mm;margin-top:2.5mm}
.escala i{flex:1;height:1.6mm;border-radius:99px;background:rgba(255,255,255,.3)}
.escala i.on{background:#fff}
.nivel .der{background:var(--s);padding:3.6mm 5mm}
.nivel .der p{font-size:12pt;font-weight:600;line-height:1.3}
.nivel .der ul{list-style:none;margin-top:2mm;font-size:9.4pt;color:#33465f}
.nivel .der li{display:flex;gap:2mm;align-items:flex-start;margin-top:1mm}
.nivel .der svg{width:4mm;height:4mm;flex:none;margin-top:.5mm;color:var(--c)}
.saber{font-size:10.2pt;line-height:1.5;color:#1c2c44}
.saber.largo{font-size:9.5pt;line-height:1.45}
.saber.muy-largo{font-size:8.9pt;line-height:1.42}
.saber>:first-child{margin-top:0}
.saber p{margin-top:2mm}.saber ul,.saber ol{margin:2mm 0 0 5mm}.saber li{margin-top:.8mm}.saber h4{font-size:1em;font-weight:650;margin-top:2.5mm}
.pasos{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm}
.paso{border:.25mm solid #dfe5ee;border-radius:3.2mm;overflow:hidden;break-inside:avoid}
.paso header{display:flex;align-items:center;gap:2mm;padding:1.9mm 3.2mm;font-weight:650;font-size:10pt;color:#fff}
.paso header svg{width:4.4mm;height:4.4mm}
.paso ul{list-style:none;padding:1.6mm 3.2mm 2.8mm;font-size:8.8pt;line-height:1.38}
.paso li{padding-left:3.4mm;position:relative;margin-top:1.2mm}
.paso li::before{content:'';position:absolute;left:0;top:1.9mm;width:1.5mm;height:1.5mm;border-radius:50%;background:var(--c)}
.abajo{display:grid;grid-template-columns:1fr 1fr;gap:3mm;margin-top:3mm}
.abajo .caja{padding:3mm 3.6mm}
.kit{list-style:none;display:grid;grid-template-columns:1fr 1fr;gap:1.5mm 3mm;margin-top:2mm;font-size:8.6pt;line-height:1.25}
.kit li{display:flex;align-items:center;gap:1.8mm}
.kit li::before{content:'';width:3.2mm;height:3.2mm;border:.35mm solid #5b6b82;border-radius:.8mm;flex:none}
.linea{display:flex;align-items:flex-end;gap:2mm;font-size:8.6pt;margin-top:2.6mm;color:#33465f}
.linea::after{content:'';flex:1;border-bottom:.3mm solid #9aa7ba;margin-bottom:.8mm}
.telefonos{display:flex;align-items:center;gap:6mm;margin-top:3mm;background:#0a1628;color:#fff;border-radius:3.2mm;padding:2.6mm 5mm;break-inside:avoid}
.telefonos svg{width:7mm;height:7mm;color:#5ee6c0;flex:none}
.tel b{display:block;font-size:14pt;font-weight:650;line-height:1.05}
.tel span{font-size:7.6pt;color:#c8d3e2}
.tel.principal{display:flex;align-items:center;gap:3mm;margin-right:auto}
.tel.principal b{font-size:22pt}
.aviso{display:flex;gap:2.4mm;align-items:flex-start;margin-top:3mm;padding:2.4mm 3.6mm;border-radius:3.2mm;background:#e9f7f2;color:#0b5c49;font-size:8.6pt;line-height:1.4;break-inside:avoid}
.aviso svg{width:4.6mm;height:4.6mm;flex:none;margin-top:.3mm}
h2{margin:5mm 0 2.2mm;font-size:12pt}
`;

/** Texto de la IA (Markdown sencillo) a HTML seguro: párrafos, listas, negritas y subtítulos. */
export function textoAHtml(texto) {
  const en = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>');
  const sal = [];
  let lista = null;
  const cerrar = () => { if (lista) { sal.push(`</${lista}>`); lista = null; } };
  for (const cruda of String(texto ?? '').replace(/\r/g, '').split('\n')) {
    const l = cruda.trim();
    if (!l) { cerrar(); continue; }
    const vi = l.match(/^[-*•]\s+(.*)$/), nu = l.match(/^\d+[.)]\s+(.*)$/), ti = l.match(/^#{1,6}\s+(.*)$/);
    if (vi || nu) {
      const t = vi ? 'ul' : 'ol';
      if (lista !== t) { cerrar(); sal.push(`<${t}>`); lista = t; }
      sal.push(`<li>${en((vi ?? nu)[1])}</li>`);
    } else { cerrar(); sal.push(ti ? `<h4>${en(ti[1])}</h4>` : `<p>${en(l)}</p>`); }
  }
  cerrar();
  return sal.join('');
}

function textoBase(x, zona) {
  const a = amenaza(x.tipo_amenaza).nombre.toLowerCase();
  const quienes = [x.menores_5 && 'niños pequeños', x.adultos_mayores && 'adultos mayores', x.personas_discapacidad && 'personas con discapacidad'].filter(Boolean);
  return [
    `Su vivienda queda en una zona donde puede haber ${a}. Por eso es importante que toda la familia sepa qué hacer antes de que llueva fuerte.`,
    quienes.length ? `En su casa hay ${quienes.join(', ')}: ellos salen primero y necesitan que alguien los acompañe.` : '',
    zona?.umbral_lluvia_mm_h ? `La alerta de su zona se activa cuando llueve más de ${zona.umbral_lluvia_mm_h} milímetros en una hora.` : '',
  ].filter(Boolean).join('\n\n');
}

export function htmlFicha(datos, x, texto, { imprimir = false } = {}) {
  const nv = NIVEL[x.nivel] ?? NIVEL.medio, a = amenaza(x.tipo_amenaza), g = GUIA[x.tipo_amenaza] ?? GUIA.inundacion;
  const zona = datos.plan.find((z) => z.id_zona === x.id_zona);
  const pos = { bajo: 1, medio: 2, alto: 3, critico: 4 }[x.nivel] ?? 2;
  const cuerpoTexto = String(texto ?? '').trim() || textoBase(x, zona);
  const cuerpo = portada({
    tipo: 'Gestión del riesgo', titulo: 'Información para cuidar a su familia', tono: a.color, derecha: `Entregada el ${esc(fechaLarga())}`,
    chips: [chip(`${x.barrio}, ${String(x.localidad).replace('Localidad ', '')}`, { icono: ICONO.ubicacion, fuerte: true }), chip(`Vivienda ${x.id_inmueble}`, { icono: ICONO.casa }), chip(`Amenaza: ${a.nombre.toLowerCase()}`, { icono: ICONO[x.tipo_amenaza] ?? '' })],
  }) + `
<main class="px">
  <div class="nivel" style="--c:${nv.color};--s:${nv.suave}">
    <div class="izq"><span>Nivel de riesgo</span><b>${esc(nv.sencillo)}</b><div class="escala">${[1, 2, 3, 4].map((i) => `<i class="${i <= pos ? 'on' : ''}"></i>`).join('')}</div></div>
    <div class="der"><p>${esc(FRASE[x.nivel] ?? FRASE.medio)}</p><ul>
      <li>${ICONO.ok}<span><b>Lo que hará la Alcaldía:</b> ${esc(ALCALDIA[x.medida] ?? '')}</span></li>
      ${zona?.umbral_lluvia_mm_h ? `<li>${ICONO.lluvia}<span><b>Alerta por lluvia:</b> cuando llueva más de ${esc(zona.umbral_lluvia_mm_h)} mm en una hora.</span></li>` : ''}
    </ul></div>
  </div>

  <h2>Lo que debe saber</h2>
  <div class="saber${cuerpoTexto.length > 950 ? ' muy-largo' : cuerpoTexto.length > 600 ? ' largo' : ''}">${textoAHtml(cuerpoTexto)}</div>

  <h2>Qué hacer</h2>
  <div class="pasos">
    <div class="paso" style="--c:#2563eb"><header style="background:#2563eb">${ICONO.reloj}Antes</header><ul>${g.antes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
    <div class="paso" style="--c:#c2410c"><header style="background:#c2410c">${ICONO.alerta}Durante</header><ul>${g.durante.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
    <div class="paso" style="--c:#0f8f70"><header style="background:#0f8f70">${ICONO.ok}Después</header><ul>${g.despues.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
  </div>

  <div class="abajo">
    <div class="caja evitar"><h3 style="display:flex;align-items:center;gap:2mm"><span style="width:4.6mm;height:4.6mm;color:#0f8f70">${ICONO.mochila}</span>Mochila de emergencia</h3><ul class="kit">${KIT.map((k) => `<li>${esc(k)}</li>`).join('')}</ul></div>
    <div class="caja evitar"><h3 style="display:flex;align-items:center;gap:2mm"><span style="width:4.6mm;height:4.6mm;color:#0f8f70">${ICONO.personas}</span>Nuestro plan familiar</h3>
      <div class="linea">Punto de encuentro:</div><div class="linea">A quién llamamos:</div><div class="linea">Quién ayuda a los niños y mayores:</div></div>
  </div>

  <div class="telefonos">
    <div class="tel principal">${ICONO.telefono}<b>123</b><span>Emergencias,<br>a cualquier hora</span></div>
    <div class="tel"><b>119</b><span>Bomberos</span></div>
    <div class="tel"><b>132</b><span>Cruz Roja</span></div>
    <div class="tel"><b>144</b><span>Defensa Civil</span></div>
  </div>
  <div class="aviso">${ICONO.campana}<span><b>Reciba las alertas en su teléfono.</b> Inscríbase gratis con su dirección en la página de AlertMe o pídaselo al funcionario en la visita. Le avisamos por WhatsApp, SMS o llamada cuando la lluvia pase el umbral de su zona.</span></div>
</main>`;
  return documento({ titulo: `Ficha para la familia · ${x.id_inmueble}`, pie: `AlertMe · Ficha de la vivienda ${x.id_inmueble} · Texto preparado con IA local y revisado por el funcionario · Demo con datos sintéticos`, cuerpo, css: CSS, imprimir });
}
