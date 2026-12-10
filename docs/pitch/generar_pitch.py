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
    1: '[0:00 – 0:40] Sin saludo, mirando al jurado. «Hace cuatro años me senté con estudiantes de un colegio de Soledad. Nos contaron cómo un arroyo se les metió a la casa y se llevó sus electrodomésticos. (pausa) Imagínenlo un segundo. Una tarde de lluvia. El agua que entra por debajo de la puerta. Y en minutos, lo que a una familia le costó años, se pierde. (pausa) Ese día entendí algo que no se me ha olvidado: esto no se trata de números. Se trata de vidas.»',
    2: '[0:40 – 1:05] «Y aun así, los números duelen. En un siglo, los arroyos de Barranquilla han matado al menos a 117 personas. La ciudad invirtió más de 710 mil millones de pesos en canalizarlos, y cambió. Pero no se puede canalizar todo. En junio de este año, en Soledad, 1.260 familias quedaron damnificadas, con agua de hasta un metro dentro de la casa.»',
    3: '[1:05 – 1:20] «Con lo que escuchamos en ese salón armamos un prototipo de alerta temprana. Lo presentamos en la Americana. Y ahí se quedó: nunca tomó forma. (pausa larga) Hasta hoy.»',
    4: '[1:20 – 1:25] «Esto es AlertMe. La lluvia no avisa. AlertMe sí.»',
    5: '[1:25 – 1:50] «El problema no es saber que va a llover. Es que cuando llueve, nadie sabe a quién avisar primero. 20 de septiembre, una de la tarde: en Puerto Nuevo caen 47 milímetros por hora y el límite es 25. Está al 188 % del umbral. ¿Quién vive ahí? ¿Hay niños, adultos mayores? Hoy esa respuesta está en fichas, mapas y teléfonos que no se hablan. La lluvia tarda minutos; la respuesta, horas.»',
    6: '[1:50 – 2:25] Frase obligatoria de QVAC al final. «AlertMe le entrega a la Secretaría cuatro cosas. Una red de contactos: SMS, WhatsApp, Telegram, llamada y push, solo a quien aceptó. Un agente de IA con flujos propios: ustedes ponen la regla, él prioriza, redacta y les pide aprobación. Un mapa y un plan con costo para cada zona, para decidir antes y no después. Y toda la IA es QVAC: en este portátil y en el servidor Fabric del evento. Lo que trae datos de un hogar nunca sale del equipo. Cero IAs cerradas en la nube.»',
    7: '[2:25 – 3:40] Cambiar a la landing. «Apagué el wifi. Todo lo que van a ver corre aquí.» 1) Landing, tocar el ejemplo: «Cualquier persona de la ciudad escribe su dirección y sabe si está en riesgo y qué hacer.» 2) App, «¿Por qué INM-00352 es crítico?»: «90,1, crítico. Las barras dicen por qué: 15 personas, amenaza alta, cerca del cauce. Lo escribe la IA aquí, sin internet.» 3) «¿Qué pasa si llueve 47 mm?» y «Simular notificación»: «Esto es lo que AlertMe hace solo cada 15 minutos: detecta, prioriza y prepara el aviso por todos los canales. Prevención aprueba y sale.» Señalar «IA local · QVAC · sin internet» y volver al deck.',
    8: '[3:40 – 3:55] «Con el plan, las viviendas en riesgo crítico pasan de 110 a 5. Cada triángulo es una familia. Y los niños menores de 5 años en riesgo crítico pasan de 149 a 3.»',
    9: '[3:55 – 4:20] Mirando a la Alcaldía. «Sabemos que no hay plata a la lata. Por eso AlertMe apuesta por la prevención: el plan cuesta la mitad de reubicar a todos. Cero pesos en licencias y por consulta de IA. Se opera desde un portátil. Y llevarlo a otro distrito o municipio es un archivo de configuración. No todo se arregla con concreto: se arregla sabiendo antes.»',
    10: '[4:20 – 4:42] «¿El equipo? Lo tienen enfrente. Soy Dylan Peña, activista y líder juvenil de Barranquilla. Joven investigador: presidí un semillero y estuve en la COP16 de Cali. Y construyo agentes de IA de voz y chat. No soy una empresa grande: soy uno. Y llevo cuatro años con ese salón de Soledad en la cabeza. Lo que construyó una persona con QVAC, imagínenlo con la Secretaría detrás.»',
    11: '[4:42 – 5:00] Lento. «Esos estudiantes no necesitaban un mapa bonito. Necesitaban que alguien les avisara a tiempo. (pausa) Que el aviso llegue antes que el arroyo. La lluvia no avisa. AlertMe sí. Gracias.»',
    12: 'ANEXO: cuatro trabajos (limpia, mide, planea, avisa): 142 correcciones, 910 viviendas, 14 zonas, cada 15 min.',
    13: 'ANEXO: toda la IA es QVAC. Filtro: datos de un hogar → Qwen3 en el PC; si no, Fabric. Seis modelos en CPU.',
    14: 'ANEXO: el problema (datos dispersos).',
    15: 'ANEXO: R = A × V × E. INM-00352 de El Porvenir, 90,1 crítico; las barras dicen por qué. Con reubicación baja a 0.',
    16: 'ANEXO: costo. Canalizar todo, 252.741 M; reubicar todo, 67.905 M; plan AlertMe, 34.705 M. Costos de referencia del reto.',
    17: 'ANEXO: ciclo cada 15 min; en modo real Prevención aprueba; solo a quien aceptó (Ley 1581); CAP 1.2.',
    18: 'ANEXO: seis canales; los proveedores solo transportan, responde el agente con QVAC; ante peligro, llame al 123.',
    19: 'ANEXO: lo que recibe la familia y la llamada con voz QVAC generada en el PC.',
    20: 'ANEXO: 303 pruebas automáticas, seis modelos QVAC, seis canales, tres apps, 0 pesos en licencias.',
    21: 'ANEXO: la Alcaldía lo opera en un portátil; capas oficiales probadas; otro municipio es un archivo de configuración.',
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
