# Genera las láminas del pitch a partir de docs/pitch/deck/index.html:
#   docs/pitch/pitch-alertme.pdf   (vectorial, una página por lámina, desde el navegador)
#   docs/pitch/pitch-alertme.pptx  (cada texto de la lámina es un cuadro editable sobre una imagen del fondo sin texto)
# Uso: python docs/pitch/generar_pitch.py [--revisar]
# Requiere: python-pptx, playwright (con Microsoft Edge o Chromium) y PyMuPDF. --revisar abre el PPTX en PowerPoint (Windows)
# y exporta cada lámina a PNG en la carpeta temporal (alertme-revision) para compararla con el HTML.
import io, re, subprocess, sys, tempfile
from pathlib import Path
import fitz
from PIL import Image
from playwright.sync_api import sync_playwright
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Emu, Pt

AQUI = Path(__file__).parent
HTML = (AQUI / 'deck' / 'index.html').resolve()
PPTX, PDF = AQUI / 'pitch-alertme.pptx', AQUI / 'pitch-alertme.pdf'
EMU = 6350          # 1 px de la lámina de 1920 × 1080 en EMU (13,333 × 7,5 pulgadas)
PT = 0.5            # 1 px en puntos

NOTAS = {
    1: '[0:00–0:10] «Somos AlertMe. La lluvia no avisa. AlertMe sí.» Pausa.',
    2: '[0:10–0:30] «20 de septiembre, una de la tarde. En Puerto Nuevo caen 47 milímetros por hora y el límite es 25: la zona está al 188 % de su umbral. ¿Quién vive ahí? ¿A quién aviso primero? Hoy esa respuesta está repartida en fichas y mapas que no se hablan.»',
    3: '[0:30–0:55] «AlertMe hace cuatro trabajos: limpia los datos, mide el riesgo de cada vivienda, arma el plan y avisa.» FRASE OBLIGATORIA: «Toda la IA que van a ver es QVAC: en este portátil y en el servidor Fabric del evento. Lo que trae datos de un hogar nunca sale del equipo. Cero IAs cerradas en la nube.»',
    4: '[0:55–1:20] «Con el plan, las viviendas en riesgo crítico pasan de 110 a 5. Y donde más importa: los niños menores de 5 años en riesgo crítico pasan de 149 a 3, los adultos mayores de 77 a 8 y las personas con discapacidad de 13 a 0.»',
    5: '[1:20–4:20] DEMO EN VIVO (ver guion-5-min.md). Antes de empezar: «Apagué el wifi. Todo lo que van a ver corre en este portátil.» 1) Landing: dirección. 2) ¿Por qué INM-00352 es crítico? + ficha. 3) Plan para San Isidro + panel Plan. 4) ¿Qué pasa si llueve 47 mm? + Simular notificación.',
    6: '[4:20–4:45] «Cada pregunta pasa por un filtro. Si trae datos de un hogar, la responde Qwen3 en este PC; si no, puede ir a Fabric del evento. Sin wifi, como acaban de ver, sigue funcionando. Seis modelos QVAC en CPU: chat, búsqueda, rerank, dictado, voz y OCR.»',
    7: '[4:45–5:00] Lento. «Prevenir es decidir antes. AlertMe dice dónde, con qué y en qué orden. Y cuando llueve, avisa. Gracias.»',
    8: 'ANEXO para preguntas: el problema (datos dispersos).',
    9: 'ANEXO: R = A × V × E. INM-00352 de El Porvenir, 90,1 crítico; las barras dicen por qué. Con reubicación baja a 0.',
    10: 'ANEXO: costo. Canalizar todo, 252.741 M; reubicar todo, 67.905 M; plan AlertMe, 34.705 M. Costos de referencia del reto.',
    11: 'ANEXO: ciclo cada 15 min; en modo real Prevención aprueba; solo a quien aceptó (Ley 1581); CAP 1.2.',
    12: 'ANEXO: seis canales; los proveedores solo transportan, responde el agente con QVAC; ante peligro, llame al 123.',
    13: 'ANEXO: lo que recibe la familia y la llamada con voz QVAC generada en el PC.',
    14: 'ANEXO: 303 pruebas automáticas, seis modelos QVAC, seis canales, tres apps, 0 pesos en licencias.',
    15: 'ANEXO: la Alcaldía lo opera en un portátil; capas oficiales probadas; otro municipio es un archivo de configuración.',
}

EXTRAER = r"""() => {
  const lam = document.querySelector('.lamina.activa');
  return [...lam.querySelectorAll('.t')].map((el) => {
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    const paras = [[]];
    const walk = (node) => { for (const c of node.childNodes) {
      if (c.nodeType === 3) { let t = c.textContent.replace(/\s+/g, ' '); if (!t) continue;
        const st = getComputedStyle(c.parentElement); if (st.textTransform === 'uppercase') t = t.toUpperCase();
        paras[paras.length - 1].push({ t, color: st.color, w: Number(st.fontWeight), size: parseFloat(st.fontSize), ls: st.letterSpacing });
      } else if (c.nodeName === 'BR') paras.push([]);
      else if (c.nodeType === 1 && !c.classList.contains('ico')) walk(c); } };
    walk(el);
    const lh = cs.lineHeight === 'normal' ? parseFloat(cs.fontSize) * 1.33 : parseFloat(cs.lineHeight);
    return { x: r.left, y: r.top, w: r.width, h: r.height, align: cs.textAlign, lh, size: parseFloat(cs.fontSize), ws: cs.whiteSpace, paras };
  });
}"""


def color(css):
    return RGBColor(*[int(float(v)) for v in re.findall(r'[\d.]+', css)[:3]])


def fuente(w):
    if w >= 800: return 'Segoe UI Black', False
    if w >= 700: return 'Segoe UI', True
    if w >= 600: return 'Segoe UI Semibold', False
    if w <= 300: return 'Segoe UI Light', False
    return 'Segoe UI', False


def poner_texto(sl, it):
    lineas = round(it['h'] / it['lh']) if it['lh'] else 1
    alin = {'center': PP_ALIGN.CENTER, 'right': PP_ALIGN.RIGHT}.get(it['align'], PP_ALIGN.LEFT)
    w = it['w'] * (1.04 if lineas > 1 else 1.15)
    x = it['x'] - (w - it['w']) * (0.5 if alin == PP_ALIGN.CENTER else 1 if alin == PP_ALIGN.RIGHT else 0)
    tb = sl.shapes.add_textbox(Emu(int(x * EMU)), Emu(int(it['y'] * EMU)), Emu(int(w * EMU)), Emu(int(max(it['h'], it['lh']) * EMU)))
    tf = tb.text_frame; tf.word_wrap = lineas > 1 and it['ws'] != 'nowrap'; tf.vertical_anchor = MSO_ANCHOR.TOP
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    for k, par in enumerate(it['paras']):
        pa = tf.paragraphs[0] if k == 0 else tf.add_paragraph()
        pa.alignment = alin; pa.line_spacing = Pt(it['lh'] * PT); pa.space_after = Pt(0); pa.space_before = Pt(0)
        for j, run in enumerate(par):
            t = run['t'].lstrip() if j == 0 else run['t']
            if j == len(par) - 1: t = t.rstrip()
            if not t: continue
            r = pa.add_run(); r.text = t
            nombre, negrita = fuente(run['w'])
            f = r.font; f.name = nombre; f.bold = negrita; f.size = Pt(run['size'] * PT); f.color.rgb = color(run['color'])
            if run['ls'] and run['ls'] != 'normal':
                r._r.get_or_add_rPr().set('spc', str(int(float(run['ls'].replace('px', '')) * PT * 100)))


def main():
    url = HTML.as_uri()
    prs = Presentation(); prs.slide_width, prs.slide_height = Emu(1920 * EMU), Emu(1080 * EMU)
    prs.core_properties.title = 'AlertMe · Pitch 5 minutos'; prs.core_properties.author = 'Equipo AlertMe'
    pdf = fitz.open()
    with sync_playwright() as p:
        try: b = p.chromium.launch(channel='msedge')
        except Exception: b = p.chromium.launch()
        pg = b.new_page(viewport={'width': 1920, 'height': 1080}, device_scale_factor=2)
        pg.goto(url + '?captura'); n = pg.evaluate("document.querySelectorAll('.lamina').length")
        for i in range(1, n + 1):
            pg.goto(f'{url}?captura&l={i}'); pg.wait_for_load_state('networkidle'); pg.wait_for_timeout(300)
            textos = pg.evaluate(EXTRAER)
            pdf.insert_pdf(fitz.open('pdf', pg.pdf(width='1920px', height='1080px', print_background=True, page_ranges='1')))
            pg.goto(f'{url}?captura&sintexto&l={i}'); pg.wait_for_load_state('networkidle'); pg.wait_for_timeout(300)
            buf = io.BytesIO(); Image.open(io.BytesIO(pg.screenshot())).convert('RGB').save(buf, 'JPEG', quality=88); buf.seek(0)
            sl = prs.slides.add_slide(prs.slide_layouts[6])
            sl.shapes.add_picture(buf, 0, 0, prs.slide_width, prs.slide_height)
            for it in textos:
                if any(r['t'].strip() for par in it['paras'] for r in par): poner_texto(sl, it)
            sl.notes_slide.notes_text_frame.text = NOTAS.get(i, '')
        b.close()
    prs.save(PPTX); pdf.save(PDF, garbage=3, deflate=True)
    print(f'{n} láminas → {PPTX} y {PDF}')
    if '--revisar' in sys.argv and sys.platform == 'win32':
        rev = Path(tempfile.gettempdir()) / 'alertme-revision'; rev.mkdir(exist_ok=True)
        ps = (f"$pp = New-Object -ComObject PowerPoint.Application; $d = $pp.Presentations.Open('{PPTX.resolve()}', $true, $false, $false); "
              f"$i = 1; foreach ($s in $d.Slides) {{ $s.Export('{rev}\\pptx-' + $i.ToString('00') + '.png', 'PNG', 1920, 1080); $i++ }}; "
              f"Write-Output \"PowerPoint abrió $($d.Slides.Count) láminas\"; $d.Close(); $pp.Quit()")
        r = subprocess.run(['powershell', '-NoProfile', '-Command', ps], capture_output=True, text=True)
        print(r.stdout.strip() or r.stderr.strip())


if __name__ == '__main__':
    main()
