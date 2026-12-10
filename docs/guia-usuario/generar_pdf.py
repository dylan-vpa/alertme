# Genera docs/guia-usuario/guia-usuario-alertme.pdf desde index.html (tamaño carta, una página por .pagina).
# Uso: python docs/guia-usuario/generar_pdf.py   (requiere playwright con Microsoft Edge o Chromium)
from pathlib import Path
from playwright.sync_api import sync_playwright

AQUI = Path(__file__).parent
HTML, PDF = (AQUI / 'index.html').resolve(), AQUI / 'guia-usuario-alertme.pdf'

with sync_playwright() as p:
    try: b = p.chromium.launch(channel='msedge')
    except Exception: b = p.chromium.launch()
    pg = b.new_page()
    pg.goto(HTML.as_uri()); pg.wait_for_load_state('networkidle'); pg.emulate_media(media='print')
    pg.pdf(path=str(PDF), prefer_css_page_size=True, print_background=True)
    b.close()
print(PDF)
