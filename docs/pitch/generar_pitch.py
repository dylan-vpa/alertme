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
    1: '[0:00 – 0:45] Sin saludo, mirando al jurado. Pasar a la 2 en «117» y a la 3 en «prototipo». «Hace cuatro años me senté con estudiantes de un colegio de Soledad. Nos contaron cómo un arroyo se les metió a la casa y se llevó sus electrodomésticos. (pausa) Ese día entendí que el arroyo llega en minutos, y que el aviso, cuando llega, llega tarde. En un siglo, los arroyos de Barranquilla han matado al menos a 117 personas, y en junio, en Soledad, 1.260 familias quedaron con agua de hasta un metro dentro de la casa. Con lo que nos contaron diseñamos un prototipo de alerta temprana y lo presentamos en la Americana. Se quedó en una presentación. (pausa) Cuatro años después volví por esa idea. Y esta vez no se quedó en papel.»',
    2: '(Sigue la historia) «En un siglo, los arroyos de Barranquilla han matado al menos a 117 personas, y en junio, en Soledad, 1.260 familias quedaron con agua de hasta un metro dentro de la casa.»',
    3: '(Sigue la historia) «…Se quedó en una presentación. Cuatro años después volví por esa idea. Y esta vez no se quedó en papel.»',
    4: '[0:45 – 1:00] Despacio; es la frase del reto. «El problema cabe en una frase: hoy sabemos qué casas se inundaron, pero no cuáles se van a inundar. (pausa) Saber qué familias están en riesgo antes del desastre, y no después, es la diferencia entre prevenir y lamentar.»',
    5: '[1:00 – 1:10] Al terminar, cambiar a la landing en vivo. «Por eso creamos AlertMe: un sistema de prevención que conecta a la ciudadanía con el equipo de gestión del riesgo, antes de que caiga la primera gota. Se los muestro.»',
    6: '[1:10 – 2:00] Escribir una dirección mientras se habla. «Para la ciudadanía, tres cosas. Primero, conocer su riesgo: cualquier persona escribe su dirección y en segundos sabe si vive en zona de inundación, deslizamiento o incendio, y si hay alerta por lluvia ahora mismo. Segundo, reportarlo: si ve un arroyo desbordado o una casa en peligro, lo reporta por la web, WhatsApp, SMS o Telegram y recibe un radicado. Y tercero, saber qué hacer: antes, durante y después. Cuando llueve fuerte, el aviso le llega por donde ya vive, solo si aceptó recibirlo.»',
    7: '[2:00 – 3:20] Abrir el plan; luego preguntar «¿Qué zonas atiendo primero?»; luego la alerta por lluvia y Configuración → Agente. «Para el equipo de gestión del riesgo, dos herramientas. La primera es el plan: las 910 viviendas con su riesgo de 0 a 100, explicado, y las 14 zonas con qué intervenir, con qué medida, en qué orden y cuánto cuesta. La segunda es lo que lo vuelve vivo: un agente de IA que los acompaña las 24 horas. Le preguntan «¿qué zonas atiendo primero?» y responde con el plan. Revisa la lluvia cada 15 minutos, cruza los datos y les propone decisiones con indicadores: cuántas viviendas críticas, cuántos niños, cuánto baja el riesgo. Y lo más importante: son ustedes quienes definen cómo el agente usa la información. Arman sus propios flujos, ponen las reglas y nada sale sin su aprobación.»',
    8: '[3:20 – 4:05] Volver a las láminas. Frase obligatoria de QVAC. «¿Qué hace que un sistema de alertas funcione de verdad? Que llegue a todos. AlertMe corre hasta en un Nokia: el aviso llega por SMS, sin datos ni smartphone. Y si la persona no puede leerlo, una llamada le lee el aviso con una voz generada aquí. Por WhatsApp, Telegram o la web, sin descargar nada ni registrarse. Toda la IA es QVAC: en este portátil y en el servidor Fabric del evento. Lo que trae datos de un hogar nunca sale del equipo. Cero IAs cerradas en la nube. Por eso no es un proyecto más de hackatón: es un proyecto de ciudad.»',
    9: '[4:05 – 4:20] Más lento desde aquí. «Con el plan, las viviendas en riesgo crítico pasan de 110 a 5. Y los niños menores de cinco años en riesgo crítico, de 149 a 3. Son 146 niños que dejan de dormir en riesgo crítico.»',
    10: '[4:20 – 4:40] «Soy Dylan Peña, activista y líder juvenil de Barranquilla. AlertMe no nació para ganar un hackatón. Nació en un salón de Soledad, y quiere terminar en manos del equipo de gestión del riesgo de la Alcaldía: con datos reales, conectado a toda la ciudadanía y funcionando la próxima temporada de lluvias.»',
    11: '[4:40 – 5:00] Mirando al jurado, despacio, con pausa antes de «a otro nivel». «Barranquilla aprendió a domar sus arroyos con obras. Ahora puede ganarles con información: que el aviso llegue antes que el arroyo, a cada casa, hasta al Nokia más viejo del barrio. (pausa) Prevenir, para seguir llevando a Barranquilla… a otro nivel. Gracias.»',
    12: 'ANEXO hit 01: sabe su riesgo.',
    13: 'ANEXO hit 02: el aviso le llega (teléfono).',
    14: 'ANEXO hit 03: casa por casa.',
    15: 'ANEXO hit 04: plan con costo.',
    16: 'ANEXO hit 05: agente que vigila la lluvia.',
    17: 'ANEXO: 188 % del umbral en Puerto Nuevo (escenario de la demo).',
    18: 'ANEXO: lo que recibe la Secretaría.',
    19: 'ANEXO: costo y replicabilidad.',
    20: 'ANEXO: demo en vivo sin wifi.',
    21: 'ANEXO: cuatro trabajos.',
    22: 'ANEXO: toda la IA es QVAC; seis modelos en CPU.',
    23: 'ANEXO: el problema, datos dispersos.',
    24: 'ANEXO: R = A × V × E.',
    25: 'ANEXO: costo, canalizar vs reubicar vs plan.',
    26: 'ANEXO: ciclo cada 15 min.',
    27: 'ANEXO: seis canales.',
    28: 'ANEXO: lo que recibe la familia.',
    29: 'ANEXO: 303 pruebas.',
    30: 'ANEXO: para la Alcaldía.',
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
