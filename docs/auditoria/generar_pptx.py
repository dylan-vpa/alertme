# Genera docs/auditoria/slides-alertme.pptx con texto editable (python-pptx), con el mismo contenido de docs/deck/index.html.
# Uso: python docs/auditoria/generar_pptx.py
from pathlib import Path
from pptx import Presentation
from pptx.util import Emu, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR

SALIDA = Path(__file__).with_name('slides-alertme.pptx')
FG = RGBColor(0x09, 0x09, 0x0B); MUTED = RGBColor(0x71, 0x71, 0x7A); BORDE = RGBColor(0xE4, 0xE4, 0xE7)
SUAVE = RGBColor(0xF4, 0xF4, 0xF5); BLANCO = RGBColor(0xFF, 0xFF, 0xFF)
CRIT = RGBColor(0xDC, 0x26, 0x26); ALTO = RGBColor(0xEA, 0x58, 0x0C); MEDIO = RGBColor(0xCA, 0x8A, 0x04); BAJO = RGBColor(0x16, 0xA3, 0x4A)
AZUL = RGBColor(0x25, 0x63, 0xEB)
FUENTE = 'Segoe UI'
PX = 9525  # 1 px de la lámina HTML (1280 × 720) en EMU

prs = Presentation()
prs.slide_width, prs.slide_height = Emu(1280 * PX), Emu(720 * PX)
prs.core_properties.title = 'AlertMe · Pitch'
prs.core_properties.author = 'Equipo AlertMe'
VACIA = prs.slide_layouts[6]


def p(v):
    return Emu(int(v * PX))


def texto(sl, x, y, w, h, partes, tam=16, color=FG, negrita=False, alinear=PP_ALIGN.LEFT, anclar=MSO_ANCHOR.TOP):
    """partes: str, o lista de párrafos; cada párrafo es str o lista de (texto, negrita)."""
    tb = sl.shapes.add_textbox(p(x), p(y), p(w), p(h))
    tf = tb.text_frame; tf.word_wrap = True; tf.vertical_anchor = anclar
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    parrafos = partes if isinstance(partes, list) else [partes]
    for i, par in enumerate(parrafos):
        para = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        para.alignment = alinear; para.space_after = Pt(tam * 0.35)
        trozos = par if isinstance(par, list) else [(par, negrita)]
        for t, b in trozos:
            r = para.add_run(); r.text = t
            f = r.font; f.name = FUENTE; f.size = Pt(tam); f.bold = b; f.color.rgb = color
    return tb


def caja(sl, x, y, w, h, relleno=BLANCO, borde=BORDE, grosor=1):
    s = sl.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, p(x), p(y), p(w), p(h))
    s.adjustments[0] = min(0.5, 10 / min(w, h))
    s.fill.solid(); s.fill.fore_color.rgb = relleno
    if borde is None: s.line.fill.background()
    else: s.line.color.rgb = borde; s.line.width = Pt(grosor)
    s.shadow.inherit = False
    return s


def tarjeta(sl, x, y, w, h, titulo=None, cuerpo='', suave=False, tam=13, etiqueta=None, oscuro=False):
    caja(sl, x, y, w, h, SUAVE if suave else BLANCO, None if suave else (FG if oscuro else BORDE))
    yy = y + 14
    if etiqueta:
        pill(sl, x + 16, yy, etiqueta, oscuro=oscuro); yy += 32
    if titulo:
        lineas = 2 if len(titulo) * 9.6 > w - 32 else 1
        texto(sl, x + 16, yy, w - 32, 24 * lineas, titulo, 16, negrita=True); yy += 24 * lineas + 4
    if cuerpo:
        texto(sl, x + 16, yy, w - 32, h - (yy - y) - 10, cuerpo, tam, color=FG)


def pill(sl, x, y, t, oscuro=False, ancho=None):
    w = ancho or (len(t) * 7.3 + 30)
    s = caja(sl, x, y, w, 24, FG if oscuro else BLANCO, None if oscuro else BORDE)
    s.adjustments[0] = 0.5
    tf = s.text_frame; tf.margin_left = tf.margin_right = Pt(4); tf.margin_top = tf.margin_bottom = 0
    tf.paragraphs[0].alignment = PP_ALIGN.CENTER; tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    r = tf.paragraphs[0].add_run(); r.text = t
    r.font.size = Pt(10.5); r.font.name = FUENTE; r.font.bold = True; r.font.color.rgb = BLANCO if oscuro else FG
    return w


def cabecera(sl, kicker, titulo, criterio=None, tam_titulo=34):
    d = sl.shapes.add_shape(MSO_SHAPE.OVAL, p(72), p(62), p(8), p(8)); d.fill.solid(); d.fill.fore_color.rgb = FG; d.line.fill.background()
    texto(sl, 90, 55, 800, 22, kicker, 12, MUTED, True)
    if criterio:
        w = len(criterio) * 7.4 + 40
        s = caja(sl, 1208 - w, 52, w, 26, FG, None); s.adjustments[0] = 0.5
        tf = s.text_frame; tf.paragraphs[0].alignment = PP_ALIGN.CENTER; tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        r = tf.paragraphs[0].add_run(); r.text = criterio; r.font.size = Pt(10.5); r.font.bold = True; r.font.name = FUENTE; r.font.color.rgb = BLANCO
    tam_titulo = 34 if len(titulo) <= 40 else 30 if len(titulo) <= 50 else 26
    texto(sl, 72, 96, 1136, 60, titulo, tam_titulo, FG, True)


def tabla(sl, x, y, w, filas, anchos=None, tam=12, alto_fila=30):
    t = sl.shapes.add_table(len(filas), len(filas[0]), p(x), p(y), p(w), p(alto_fila * len(filas))).table
    anchos = anchos or [1 / len(filas[0])] * len(filas[0])
    for j, a in enumerate(anchos): t.columns[j].width = p(w * a)
    for i, fila in enumerate(filas):
        t.rows[i].height = p(alto_fila)
        for j, v in enumerate(fila):
            c = t.cell(i, j); c.fill.solid(); c.fill.fore_color.rgb = SUAVE if i == 0 else BLANCO
            c.margin_left = c.margin_right = Pt(6); c.margin_top = c.margin_bottom = Pt(3)
            tf = c.text_frame; tf.word_wrap = True
            trozos = v if isinstance(v, list) else [(str(v), i == 0)]
            para = tf.paragraphs[0]
            for tx, b in trozos:
                r = para.add_run(); r.text = tx; r.font.size = Pt(tam); r.font.name = FUENTE; r.font.bold = b
                r.font.color.rgb = MUTED if i == 0 else FG
    return t


def stat(sl, x, y, w, h, valor, etiqueta, color=FG, tam=30):
    caja(sl, x, y, w, h)
    texto(sl, x + 16, y + 12, w - 32, 44, valor, tam, color, True)
    texto(sl, x + 16, y + 58, w - 32, h - 62, etiqueta, 11.5, MUTED)


def barra(sl, x, y, w, frac, color, alto=10):
    caja(sl, x, y, w, alto, SUAVE, None).adjustments[0] = 0.5
    if frac > 0:
        b = caja(sl, x, y, max(alto, w * frac), alto, color, None); b.adjustments[0] = 0.5


def nota(sl, t):
    sl.notes_slide.notes_text_frame.text = t


def nueva():
    return prs.slides.add_slide(VACIA)


# 1 · Portada
s = nueva()
texto(s, 72, 56, 1136, 40, 'Tether Caribe Hack · Reto QVAC «Sé tu propio centro de datos» y reto «Territorio Previene» de la Alcaldía · Barranquilla, diciembre de 2026', 12, MUTED, True)
texto(s, 72, 180, 1136, 90, 'AlertMe', 72, FG, True)
texto(s, 72, 285, 900, 90, '¿Qué zonas atiendo primero, con qué medida y por qué? Respondido inmueble por inmueble, y con la alerta que llega sola al celular de las familias cuando llueve. Toda la IA corre con QVAC de Tether.', 20, RGBColor(0x3F, 0x3F, 0x46))
xx = 72
for t, o in [('Riesgo explicable 0–100', False), ('Plan por zona con costo y meta', False), ('Alerta por SMS, WhatsApp y llamada', False)]:
    xx += pill(s, xx, 385, t, o) + 8
xx = 72
for t, o in [('Propagación de 3 amenazas', False), ('IA con QVAC · sin nubes cerradas', True)]:
    xx += pill(s, xx, 417, t, o) + 8
tarjeta(s, 72, 465, 560, 90, None, [[('0 ', True), ('llamadas a IAs cerradas en la nube', True)], 'OpenAI, Anthropic, OpenRouter… Lo verifica test/sin-nube.test.js.'], tam=14)
tarjeta(s, 648, 465, 560, 90, None, [[('1 portátil con CPU basta.', True)], 'Con el wifi apagado todo sigue con el modelo local. Con red, QVAC Fabric del evento acelera el texto.'], tam=14)
texto(s, 72, 650, 1136, 24, 'Cifras del modelo 1.2.0 sobre el sample del reto (datos sintéticos de los mentores). Las genera node scripts/modelo.js.', 11, MUTED)
nota(s, 'Abrir con la pregunta del reto. Decir de una vez: «toda la IA corre con QVAC; 0 llamadas a IAs cerradas en la nube». No leer las etiquetas.')

# 2 · Problema
s = nueva()
cabecera(s, 'El problema', 'La información para prevenir existe, pero está dispersa', 'Problema e impacto · 25 %')
for i, (t, c) in enumerate([('Fichas de visita', 'Papel y hojas de cálculo, sin georreferenciar bien.'), ('Predios', 'Material, estado, ocupación formal o informal.'), ('Eventos', 'Emergencias por zona, no por vivienda.'), ('Mapas de amenaza', 'Polígonos y cauces en otro formato.')]):
    tarjeta(s, 72 + i * 288, 180, 272, 110, t, c, tam=13)
tarjeta(s, 72, 310, 1136, 90, None, [[('Nadie responde rápido ', False), ('dónde intervenir, con qué medida y en qué orden', True), (', ni ', False), ('cuántos críticos bajarían', True), (' si se ejecuta el plan.', False)]], suave=True, tam=20)
for i, (v, e) in enumerate([('910', 'inmuebles en zona de amenaza'), ('4.560', 'personas en 1.220 hogares'), ('14', 'zonas: 7 inundación, 5 deslizamiento, 2 incendio')]):
    stat(s, 72 + i * 384, 420, 368, 110, v, e)
nota(s, '30 segundos. La pregunta del reto, literal. Las tres cifras son del sample.')

# 3 · Arquitectura
s = nueva()
cabecera(s, 'Ejecución en hardware local', 'Toda la IA es QVAC: en este portátil o en Fabric del evento', 'Presentación · 15 % · Arquitectura · 5 %')
tarjeta(s, 72, 175, 350, 140, None, ['/ landing ciudadana', '/app app interna con roles', 'PWA instalable'], etiqueta='Navegador', tam=13)
texto(s, 428, 230, 30, 30, '→', 22, MUTED, alinear=PP_ALIGN.CENTER)
tarjeta(s, 465, 175, 350, 140, None, 'API REST, sesiones y roles (SQLite local), modelo de riesgo, plan, propagación, alerta CAP y mapa base offline', etiqueta='Servidor Node local · :4321', tam=13)
texto(s, 821, 230, 30, 30, '→', 22, MUTED, alinear=PP_ALIGN.CENTER)
tarjeta(s, 858, 175, 350, 140, None, 'Qwen3 1.7B, GTE-Large, Whisper, Supertonic, docTR y BGE en CPU. Fabric del evento (modelo de 27B que ofrece QVAC) para texto sin datos de hogares', etiqueta='QVAC SDK · en el mismo PC', oscuro=True, tam=13)
tarjeta(s, 72, 335, 560, 120, 'Ruta de los datos', 'CSV y GeoJSON del territorio → validación (142 hallazgos trazados) → modelo de riesgo → plan por zona → API → mapa, tablas y chat.', tam=13)
tarjeta(s, 648, 335, 560, 120, 'Ruta de la inferencia', 'Pregunta → enrutador determinista → datos del modelo → filtro aptaFabric → QVAC Fabric si no trae datos de viviendas u hogares; si no, QVAC local → texto con sus fuentes. Si Fabric cae, responde el modelo local.', tam=13)
tarjeta(s, 72, 475, 1136, 110, None, [[('Topología: ', True), ('un solo equipo. Otro equipo de la red usa la IA abriendo la app que sirve este PC. Para los mensajes entrantes de SMS, WhatsApp y llamada solo se publica el webhook por HTTPS, con secreto de firma. ', False), ('Túnel Holesail: ', True), ('evaluado, no habilitado. QVAC Fabric del evento es la vía que permite el reto (punto 3); se cambia a 100 % local en Configuración.', False)]], suave=True, tam=13)
nota(s, 'Decir explícitamente: «toda la inferencia es QVAC: el SDK en este portátil y Fabric del evento, que el reto permite. Lo que trae datos de un hogar nunca sale del equipo, y con el wifi apagado sigue funcionando».')

# 4 · Datos limpios
s = nueva()
cabecera(s, 'Uso de datos y calidad técnica', 'Los datos se limpian solos y cada corrección queda trazada', 'Arquitectura técnica · 5 %')
tabla(s, 72, 180, 600, [['Error del sample', 'Encontrado', 'Tratamiento'], ['Filas duplicadas', '5', '915 filas → 910 inmuebles'], ['Latitud y longitud invertidas', '3', 'Se intercambian'], ['Barrios en MAYÚSCULAS', '6', 'Nombre bien escrito más frecuente'], ['Material o estado vacío', '37', 'Imputado y marcado «confirmar en visita»'], ['Construcciones 2026 en amenaza', '41', '39 sin visita vigente → vigilar']], [0.38, 0.17, 0.45], 12.5, 44)
tarjeta(s, 690, 180, 518, 100, 'No inventamos datos', 'Un vacío se entrega como null. El valor imputado solo entra al cálculo y aparece en la explicación del puntaje.', suave=True, tam=12.5)
tarjeta(s, 690, 292, 518, 130, 'Lo que el README no decía', '27 visitas anteriores a la construcción · 5 niveles de amenaza distintos a su polígono · 6 viviendas dentro de otra zona · 1 evento con fecha futura. En total, 142 hallazgos, cada uno con su registro.', suave=True, tam=12.5)
tarjeta(s, 690, 434, 518, 90, 'Contrato verificable', 'node scripts/verificar-contrato.js comprueba la forma de los datos y que no haya NaN.', suave=True, tam=12.5)
nota(s, 'En la demo esto es el panel de calidad de datos. Los 5 duplicados, 3 invertidas, 6 mayúsculas, 37 vacíos y 41 construcciones coinciden con lo que anunciaba el reto.')

# 5 · Modelo
s = nueva()
cabecera(s, 'Modelo de riesgo explicable · versión 1.2.0', 'Riesgo = Amenaza × Vulnerabilidad × Exposición', 'Problema e impacto · 25 %')
caja(s, 72, 175, 1136, 60, SUAVE, None)
texto(s, 92, 190, 1100, 34, 'puntaje = 100 · A^0,35 · V^0,45 · E^0,20     con     V = 0,6 · V física + 0,4 · V social', 20, FG, True)
for i, (t, pct, c) in enumerate([('Amenaza', '35 %', 'Nivel del sitio · distancia al cauce, pendiente o vegetación · emergencias de la zona'), ('Vulnerabilidad', '45 %', 'Material, estado, informalidad · menores de 5, adultos mayores, discapacidad, SISBÉN, tenencia'), ('Exposición', '20 %', 'Personas en el inmueble, con piso de 0,6: ocupar la zona ya es exposición')]):
    tarjeta(s, 72 + i * 384, 255, 368, 130, f'{t} · {pct}', c, tam=13)
tarjeta(s, 72, 405, 560, 130, None, 'Ley 1523 de 2012 (art. 4) · Decreto 1807 de 2014 (arts. 8–10, 18, 20, 23) · SGC 2016, fragilidad y prueba de mitigabilidad (§6.3) · matriz MinAmbiente 2014 · UNGRD 2025, poblaciones prioritarias', etiqueta='Oficial', tam=13)
tarjeta(s, 648, 405, 560, 130, None, 'Los pesos 35/45/20 y 0,6/0,4, los pesos internos, los cortes 75/65/50 y la categoría «crítico». Ninguna norma colombiana los fija. Están versionados en /api/modelo.', etiqueta='Supuesto nuestro', tam=13)
nota(s, 'Ninguna fuente oficial pondera A, V y E; los pesos son nuestros y lo decimos. La vulnerabilidad pesa más porque el impacto en poblaciones vulnerables es el criterio con más peso del reto.')

# 6 · Dónde y por qué
s = nueva()
cabecera(s, 'Dónde y por qué', 'Cada puntaje se explica variable por variable', 'Problema e impacto · 25 %')
tabla(s, 72, 180, 560, [['Nivel', 'Puntaje', 'Inmuebles', 'Personas'], ['Crítico', '≥ 75', '110 (12 %)', '705'], ['Alto', '65–75', '238', '1.248'], ['Medio', '50–65', '379', '1.888'], ['Bajo', '< 50', '183', '719']], [0.3, 0.2, 0.28, 0.22], 14, 40)
tarjeta(s, 72, 395, 560, 110, None, [[('Capa oficial al lado ', True), ('(matriz MinAmbiente × fragilidad SGC): 419 en riesgo alto, de ellos ', False), ('90 no mitigables', True), ('. La norma no dice por cuál empezar: nuestro puntaje ordena dentro de cada categoría.', False)]], suave=True, tam=13)
caja(s, 648, 180, 560, 360)
texto(s, 668, 196, 400, 26, 'INM-00352 · El Porvenir', 17, FG, True)
texto(s, 1050, 198, 140, 24, '90,1 · crítico', 13, CRIT, True, PP_ALIGN.RIGHT)
texto(s, 668, 226, 520, 20, 'Posición 2 de 910. Lo que sube el puntaje:', 11.5, MUTED)
aportes = [('Personas que viven en el inmueble (15)', 19.9, MUTED), ('Amenaza alta del sitio', 17.5, CRIT), ('Cercanía al cauce (55 m)', 8.2, CRIT), ('Estado estructural malo', 7.5, ALTO), ('3 menores de 5 y 1 adulto mayor', 7.2, AZUL), ('Emergencias en la zona (15)', 7.0, CRIT)]
for i, (t, v, c) in enumerate(aportes):
    yy = 254 + i * 40
    texto(s, 668, yy, 420, 18, t, 11.5)
    texto(s, 1100, yy, 88, 18, '+' + f'{v:.1f}'.replace('.', ','), 11.5, FG, True, PP_ALIGN.RIGHT)
    barra(s, 668, yy + 22, 520, v / 20, c, 8)
texto(s, 668, 500, 520, 34, 'Los aportes suman el puntaje (± 1 por redondeo). En la app: «Explicar con IA local» y «Ficha para la familia».', 10.5, MUTED)
nota(s, 'En la demo se abre INM-00352. Mostrar las barras y pulsar «Explicar con IA local».')

# 7 · Plan y meta
s = nueva()
cabecera(s, 'Plan por zona y meta', 'Críticos de 110 a 5 (−95 %) por $34.705 millones', 'Problema e impacto · 25 %')
for i, (v, e, c) in enumerate([('110 → 5', 'inmuebles críticos', BAJO), ('1.791', 'personas bajan al menos un nivel', FG), ('348 → 36', 'altos y críticos juntos', FG), ('91', 'reubicaciones (555 personas)', FG)]):
    stat(s, 72 + i * 288, 175, 272, 100, v, e, c, 28)
tabla(s, 72, 295, 560, [['Amenaza', 'Medida principal', 'Regla'], ['Ladera', 'Reubicar', 'Ladera informal o empinada sin muro: la obra individual no estabiliza'], ['Cauce', 'Mitigar', 'Limpieza del cauce + mejoramiento de vivienda'], ['Incendio', 'Vigilar', 'Franja cortafuego de 30 m + comunicar']], [0.2, 0.25, 0.55], 12, 50)
texto(s, 72, 505, 560, 50, 'Prueba de mitigabilidad (SGC §6.3; Decreto 1807 art. 18): si mitigar no saca del alto, se reubica → 20 de las 91.', 11.5, MUTED)
caja(s, 648, 295, 560, 200, SUAVE, None)
texto(s, 668, 308, 520, 24, 'Comparación de costos', 16, FG, True)
for i, (t, v, frac, c) in enumerate([('Canalizar todos los cauces', '$252.741 M', 1, RGBColor(0xA1, 0xA1, 0xAA)), ('Reubicar todo lo alto y crítico', '$67.905 M', 0.269, MUTED), ('El plan', '$34.705 M', 0.137, FG)]):
    yy = 345 + i * 46
    texto(s, 668, yy, 360, 18, t, 12); texto(s, 1040, yy, 148, 18, v, 12, FG, True, PP_ALIGN.RIGHT)
    barra(s, 668, yy + 22, 520, frac, c, 10)
texto(s, 648, 505, 560, 60, 'Hoy en riesgo crítico viven 149 menores de 5 años, 77 adultos mayores y 13 personas con discapacidad. Zona 1: ZI-01 San Isidro – La Esperanza, críticos de 20 a 1. Costos de referencia del reto (ficticios).', 11, MUTED)
nota(s, 'Los 5 críticos que quedan no se esconden: 4 construcciones de 2026 en vigilancia hasta la visita técnica y 1 vivienda de Villa Linda en 75,4. Vigilar y comunicar no bajan el puntaje: no inflamos la meta.')

# 8 · Alerta y propagación
s = nueva()
cabecera(s, 'Alerta temprana y propagación', 'Dónde empieza el riesgo y hasta dónde llega', 'Creatividad y originalidad · 15 %')
caja(s, 72, 175, 560, 360)
texto(s, 92, 190, 400, 24, 'Alerta por umbral de lluvia · CAP 1.2', 16, FG, True)
texto(s, 92, 222, 520, 22, [[('20 de septiembre de 2026, 1 p. m.: ', False), ('47 mm/h', True), (' en la Estación Norte.', False)]], 13)
for i, (t, v, frac, c) in enumerate([('ZI-06 Puerto Nuevo (umbral 25)', '188 %', 1, CRIT), ('ZI-07 Las Garzas (umbral 40)', '118 %', 0.628, ALTO)]):
    yy = 258 + i * 48
    texto(s, 92, yy, 380, 18, t, 12); texto(s, 500, yy, 112, 18, v, 12, c, True, PP_ALIGN.RIGHT)
    barra(s, 92, yy + 22, 520, frac, c, 10)
texto(s, 92, 370, 520, 120, [[('Notificación en ZI-06: ', True), ('46 hogares reciben el mensaje; ', False), ('7 se omiten', True), (' porque no aceptaron (Ley 1581) y 6 sin canal digital reciben visita o la alerta general.', False)]], 13)
caja(s, 648, 175, 560, 360)
texto(s, 668, 190, 400, 24, 'Propagación en cascada · 3 amenazas', 16, FG, True)
tabla(s, 668, 225, 520, [['Amenaza', 'Se propaga', 'Corta la cadena'], ['Cauce', 'Aguas abajo, ronda de 30 m', 'Limpieza del cauce'], ['Ladera', 'Ladera abajo, radio por pendiente', 'Muro y drenaje o reubicar'], ['Incendio', 'Saltos entre viviendas vecinas', 'Franja cortafuego']], [0.22, 0.42, 0.36], 11.5, 36)
texto(s, 668, 385, 520, 44, [[('ZI-01: si se desborda, ', False), ('22 inmuebles, 118 personas, 39 vulnerables', True), (' en 2,1 km aguas abajo.', False)]], 13)
texto(s, 668, 440, 520, 60, 'Supuestos: sentido del flujo, radio por pendiente y distancias de salto (sin norma). Ronda de 30 m: Decreto 2811 de 1974, art. 83.', 11, MUTED)
nota(s, 'La propagación es una capa de lectura: no cambia el puntaje ni la meta. En la demo se pregunta al chat «¿hasta dónde llega si se desborda ZI-01?».')

# 9 · Alertas reales
s = nueva()
cabecera(s, 'Del umbral al celular', 'Cuando llueve, el aviso llega solo al celular de las familias', 'Problema e impacto · Diseño y experiencia')
pasos = [('1 · Analizar', 'Datos validados: 910 inmuebles, 1.220 hogares, 14 zonas'), ('2 · Medir', 'R = A × V × E, niveles, vulnerables y meta'), ('3 · Alertar', 'Lluvia de la hora (Open-Meteo o la fecha de la demo) contra el umbral de cada zona'), ('4 · Avisar', 'SMS, WhatsApp y llamada leída con la voz local de QVAC')]
for i, (e, c) in enumerate(pasos):
    tarjeta(s, 72 + i * 290, 175, 256, 125, None, c, etiqueta=e, oscuro=(i == 3), tam=12.5)
    if i < 3: texto(s, 72 + i * 290 + 258, 225, 30, 30, '→', 20, MUTED, alinear=PP_ALIGN.CENTER)
for i, (t, c) in enumerate([('Cada 15 minutos', 'El ciclo corre solo en el servidor (server/monitoreo/ciclo.js). No repite la misma zona para la misma hora de lluvia y tiene tope diario.'), ('Humano en el circuito', 'En modo real ningún aviso sale sin la aprobación de Prevención. En modo prueba solo sale a los números de la lista blanca.'), ('Agente ciudadano', 'La persona responde por SMS o WhatsApp y el agente le dice qué hacer, con el dato de su zona. Contesta con QVAC; ante una emergencia, primero «llama al 123».')]):
    tarjeta(s, 72 + i * 384, 320, 368, 150, t, c, tam=12.5)
tarjeta(s, 72, 490, 1136, 80, None, [[('Web pública: ', True), ('cualquier persona escribe su dirección en Barranquilla y ve si cae dentro, cerca o fuera de una zona de amenaza, y puede inscribirse a las alertas de su cuadra. Nunca ve datos de un predio ni de un hogar (Ley 1581).', False)]], suave=True, tam=13)
nota(s, 'Mostrar en vivo «Correr el ciclo ahora» en el panel Ciclo de alertas: con la fecha de la demo, ZI-06 y ZI-07 pasan el umbral y llega el aviso de prueba al celular. Los proveedores de mensajería solo transportan el texto: la IA es siempre QVAC.')

# 10 · Roles
s = nueva()
cabecera(s, 'Tres roles · Ley 1581 de 2012', 'Cada usuario ve solo lo que necesita', 'Diseño y experiencia · 15 %')
for i, (e, t, items, o) in enumerate([('Prevención', 'Equipo de gestión del riesgo', ['Inmuebles, puntaje y explicación', 'Plan, costo y meta', 'Hogares sin teléfono visible', 'Aprobar y enviar avisos'], True), ('Campo', 'Funcionario de campo', ['Datos físicos del inmueble', 'Checklist de la visita técnica', 'Solo conteos de personas', 'Nunca hogares, SISBÉN ni teléfonos'], False), ('Ciudadanía', 'Web pública, SMS, WhatsApp y llamada', ['Riesgo de su dirección o barrio', 'Qué hacer antes, durante y después', 'Sin inmuebles ni hogares', 'Rutas individuales → 403'], False)]):
    tarjeta(s, 72 + i * 384, 175, 368, 220, t, ['• ' + x for x in items], etiqueta=e, oscuro=o, tam=13)
tarjeta(s, 72, 415, 560, 120, None, [[('Experiencia: ', True), ('web pública en / y app interna en /app (en su propio subdominio), con login por rol. Chat con comandos «/», PWA instalable, app de Windows y Android, diseño que funciona a 375 px.', False)]], suave=True, tam=13)
tarjeta(s, 648, 415, 560, 120, None, [[('Privacidad: ', True), ('minimización por rol en la API, no solo en la interfaz. El mapa público no lleva puntos de vivienda. Los avisos dirigidos solo van a hogares con acepta_notificaciones = True.', False)]], suave=True, tam=13)
nota(s, 'En la demo: entrar con Campo y mostrar que no ve hogares; en la web pública, pedir un inmueble → aviso de privacidad.')

# 11 · QVAC
s = nueva()
cabecera(s, 'IA con QVAC (Tether)', 'Toda la IA corre con QVAC: SDK local y Fabric del evento', 'Implementación de QVAC · 25 %')
tarjeta(s, 72, 175, 560, 260, 'Hoy, en este portátil (CPU, sin GPU)', ['QWEN3_1_7B_INST_Q4 · LLM, contexto 8.192', 'GTE_LARGE_FP16 · embeddings y RAG', '• Explica puntajes, justifica el plan y redacta la ficha para la familia', '• Elige el LLM según la RAM (getSystemResources, assessModelFit)', '• «Detener» cancela; errores tipados con reintento', '• Con red, el texto sin datos de hogares va a QVAC Fabric del evento (1 a 2 s); si cae, responde el modelo local'], tam=12.5)
tarjeta(s, 72, 450, 560, 90, None, [[('También con QVAC, en CPU: ', True), ('dictado con Whisper tiny (9,8 s de audio en 1,7 s) · voz con Supertonic 2 (0,57 s) · OCR con docTR (1,9 s por imagen) · rerank con BGE.', False)]], suave=True, tam=12.5)
for i, (v, e) in enumerate([('0', 'llamadas a IAs cerradas en la nube'), ('$0', 'por consulta'), ('0', 'datos de hogares fuera del equipo')]):
    stat(s, 648 + i * 190, 175, 178, 100, v, e)
tarjeta(s, 648, 290, 560, 145, 'Cómo lo comprobamos', 'test/sin-nube.test.js falla si aparece un proveedor de IA en la nube (OpenAI, Anthropic, OpenRouter y otros) o si se llama un modelo fuera de QVAC. La app muestra si responde Fabric o el equipo, y Prevención puede pasar a 100 % local. Búsqueda: respuesta correcta primera en 12 de 13 con GTE y 13 de 13 con rerank.', tam=12)
tarjeta(s, 648, 450, 560, 90, None, [[('La IA no decide. ', True), ('Puntaje, medida y meta son reglas auditables. La IA redacta sobre esos datos y pide validar con un técnico. Si QVAC no está listo, sale una plantilla.', False)]], suave=True, tam=12.5)
nota(s, 'Fabric del evento responde en 1 a 2 s; el modelo local en CPU tarda unos 25 s. Lo sensible (datos de hogares, Ley 1581) se queda en el equipo, funciona sin conexión y no hay factura por consulta.')

# 12 · Qué existe
s = nueva()
cabecera(s, 'Qué existe y qué hacemos distinto', 'Las piezas existen sueltas. Nadie las junta', 'Creatividad y originalidad · 15 %')
tabla(s, 72, 175, 1136, [['Pieza que ya existe', 'Qué hace', 'Qué sumamos nosotros'], ['CLIMADA (ETH Zürich · GPL-3.0)', 'R = A × E × V, medidas con costo y beneficio', 'El mismo marco, por vivienda y hogar, con medidas del Decreto 1807 y meta medible'], ['Delft-FIAT (Deltares · MIT)', 'Daño de inundación por edificio', 'Vulnerabilidad social por hogar: menores, mayores, discapacidad, SISBÉN'], ['Flow-R (UNIL)', 'Alcance de flujos ladera abajo', 'Propagación de 3 amenazas con la medida que corta la cadena'], ['CAP Composer (OMM · MIT)', 'Formato estándar de alertas', 'Alerta por umbral de lluvia por zona, que llega por SMS, WhatsApp y llamada'], ['ThinkHazard! (GFDRR · GPL-3.0)', 'Qué hacer según la amenaza', 'Ficha para la familia y agente ciudadano en lenguaje sencillo']], [0.26, 0.32, 0.42], 12, 42)
tarjeta(s, 72, 455, 1136, 90, None, [[('Nuestra combinación, que no encontramos junta en ningún proyecto abierto: ', True), ('riesgo por vivienda y hogar + plan normativo colombiano con costo y meta + alerta que llega al celular + propagación en cascada + IA con QVAC. En Colombia, lo más cercano es SIAGRD-Meta.', False)]], suave=True, tam=13)
nota(s, 'Revisión hecha el 9 de diciembre de 2026 con la API de GitHub y la web. No decir «no existe nada»: decir «no lo encontramos junto».')

# 13 · Implementación
s = nueva()
cabecera(s, 'Plan de implementación en la Alcaldía', 'Quién lo opera, en qué equipo y con qué costo', 'Potencial de implementación real')
tabla(s, 72, 175, 1136, [['Pregunta', 'Respuesta', 'Fuente'], ['Quién lo opera', 'Oficina de Gestión del Riesgo (Prevención) y funcionarios de campo; la ciudadanía usa la web, SMS y WhatsApp', 'Reto de la Alcaldía'], ['En qué equipo', 'Un PC con CPU y unos 8 GB de RAM, sin GPU; unos 1,5 GB para los modelos', 'README'], ['Que la Alcaldía ya tenga ese PC', 'No hace falta comprar hardware nuevo', 'Supuesto nuestro'], ['Licencias e IA', '$0 en licencias (software libre, MIT), $0 por consulta de IA', 'Código del repositorio'], ['Mensajería', 'Costo por mensaje con el proveedor que elija la Alcaldía', 'Tarifas del proveedor'], ['Costo del plan de prevención', '$34.705 millones para bajar los críticos de 110 a 5', 'Costos ficticios del reto']], [0.24, 0.54, 0.22], 12, 40)
tarjeta(s, 72, 470, 1136, 80, None, [[('Pasos: ', True), ('1) instalar en un PC de la Oficina; 2) cargar las capas oficiales Inundación2024 y Remoción2024; 3) piloto con el catastro abierto y datos por hogar mediante convenio (Ley 1581, art. 10 a); 4) crear usuarios por rol y la línea de mensajería.', False)]], suave=True, tam=13)
nota(s, 'Para el premio de la Alcaldía. No dar precio del PC ni de personal: no lo calculamos. Lo marcado como supuesto se dice como supuesto.')

# 14 · Réplica
s = nueva()
cabecera(s, 'Viabilidad e interoperabilidad', 'Cualquier municipio, solo con datos abiertos', 'Potencial de implementación real')
tabla(s, 72, 175, 600, [['Fuente abierta (por DIVIPOLA)', 'Qué aporta'], ['Catastro IGAC R1/R2', 'Predio y construcción: área, pisos, uso, tipificación. CC BY-SA'], ['DANE MGN y CNPV 2018', 'Manzana: población por edad, estrato, servicios'], ['UNGRD', 'Emergencias con viviendas destruidas y averiadas'], ['SGC SIMMA', '6.826 movimientos en masa (CC BY 4.0)'], ['IDEAM', 'Lluvia por estación y alerta de incendio']], [0.38, 0.62], 12, 46)
tarjeta(s, 690, 175, 518, 160, 'Por hogar: convenio con la alcaldía', 'SISBÉN, damnificados (RUD), matrícula y propietarios. La entidad los usa para su función de gestión del riesgo (Ley 1581, art. 10 a); un tercero, solo como encargado.', tam=12.5)
tarjeta(s, 690, 350, 518, 160, 'Un municipio = un JSON', 'TERRITORIO=<municipio> node scripts/modelo.js. El modelo no cambia: solo los datos de entrada. GeoJSON · API REST · CAP 1.2.', tam=12.5)
nota(s, 'El riesgo por vivienda se puede calcular en cualquier municipio solo con datos abiertos; el detalle por hogar requiere convenio. Los adaptadores aún no están construidos: decirlo si preguntan.')

# 15 · Futuro
s = nueva()
cabecera(s, 'Trabajo futuro', 'Lo que sigue, con su efecto ya medido', 'Roadmap')
for i, (t, c) in enumerate([('Fragilidad SGC en el puntaje', 'SGC 2016, Tablas 4-10 a 4-12. Los críticos pasarían de 110 a 97. Hoy solo alimenta la capa oficial.'), ('Ronda hídrica como motivo de reubicación', 'Decreto 2811 de 1974, art. 83. +10 reubicaciones (40 personas). El ancho real lo fija la autoridad ambiental.'), ('Amenaza oficial por predio', 'Profundidad, velocidad y periodo de retorno (IDEAM 2017), factor de seguridad de ladera, estudios AFD/POT.')]):
    tarjeta(s, 72 + i * 384, 175, 368, 150, t, c, tam=13)
tarjeta(s, 72, 345, 560, 100, 'Adaptadores DIVIPOLA', 'Lectores de catastro IGAC, DANE, IDEAM, SGC y UNGRD hacia el contrato de datos.', suave=True, tam=13)
tarjeta(s, 648, 345, 560, 100, 'Calibrar pesos', 'Con daños observados por vivienda, cuando existan.', suave=True, tam=13)
tarjeta(s, 72, 465, 1136, 100, 'Pendiente en canales', '• WhatsApp con plantilla aprobada por Meta para avisar sin que la persona escriba primero   • Push en segundo plano en Android   • Firma de código del instalador de Windows y del APK', tam=13)

# 16 · Criterios
s = nueva()
cabecera(s, 'Dónde ver cada criterio del reto QVAC', 'Criterios de evaluación')
tabla(s, 72, 175, 1136, [['Criterio', 'Peso', 'Dónde lo ven'], ['Problema e impacto', '25 %', 'Críticos de 110 a 5, 1.791 personas bajan de nivel, 149 menores de 5 años en riesgo crítico hoy'], ['Implementación de QVAC', '25 %', 'SDK en el dispositivo (Qwen3, GTE-Large, Whisper, Supertonic, docTR, BGE) y Fabric del evento con filtro de datos sensibles y relevo local; 0 IAs cerradas, con prueba automática'], ['Diseño y experiencia', '15 %', 'Web «¿tu dirección está en riesgo?», app con 3 roles, chat con comandos «/», alertas por SMS, WhatsApp y llamada, PWA, Windows y Android'], ['Creatividad y originalidad', '15 %', 'Riesgo por hogar + plan normativo + alerta + propagación + IA con QVAC'], ['Presentación', '15 %', 'Demo en vivo en este portátil, también con el wifi apagado'], ['Arquitectura técnica', '5 %', 'README, docs/arquitectura.md, más de 250 pruebas automáticas, guía de auditoría en docs/auditoria/']], [0.25, 0.1, 0.65], 12.5, 52)

# 17 · Cierre
s = nueva()
texto(s, 72, 56, 400, 22, 'Cierre', 12, MUTED, True)
texto(s, 72, 190, 1100, 90, 'Prevenir es decidir antes.', 60, FG, True)
texto(s, 72, 290, 960, 70, 'Con AlertMe, el equipo de gestión del riesgo sabe dónde, con qué y en qué orden, lo explica inmueble por inmueble y avisa a tiempo a las familias.', 20, RGBColor(0x3F, 0x3F, 0x46))
for i, (v, e) in enumerate([('110 → 5', 'críticos'), ('1.791', 'personas bajan de nivel'), ('$34.705 M', 'costo del plan'), ('0', 'llamadas a IAs cerradas en la nube')]):
    stat(s, 72 + i * 288, 395, 272, 110, v, e, tam=26)
texto(s, 72, 650, 1136, 24, 'Datos sintéticos del reto. Costos de referencia ficticios. Pesos: supuesto del equipo, versionados y ajustables.', 11, MUTED)

prs.save(SALIDA)
print(SALIDA, len(prs.slides), 'láminas')
