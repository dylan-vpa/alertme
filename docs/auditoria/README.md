# Auditoría de AlertMe (Tether Caribe Hack 2026)

Guía para quien audita el repositorio: qué hace la app, dónde está cada cosa, cómo reproducirla, cómo comprobar que toda la IA es QVAC y qué falta. Revisado el 10 de diciembre de 2026 sobre `main` 08c57a9 más esta rama.

| Documento | Para qué |
|---|---|
| [metodologia-alertme.pdf](metodologia-alertme.pdf) (fuente: [metodologia.html](metodologia.html)) | Cómo se limpian los datos, cómo se aplica la fórmula de riesgo del reto, cómo se revisan los riesgos, plan, alertas y papel de la IA. Incluye todo `docs/modelo.md` (validación, variables y pesos, niveles, reglas, plan por zona, costeo, propagación, fuentes) más alertas, IA y reproducibilidad. Tamaño carta, 19 páginas |
| [slides-alertme.pdf](slides-alertme.pdf) (fuente: [../deck/index.html](../deck/index.html)) | Láminas del pitch, 17 páginas |
| [slides-alertme.pptx](slides-alertme.pptx) | Las mismas 17 láminas en PowerPoint, con las notas del orador. Texto y formas editables (no son imágenes). Se genera con `python docs/auditoria/generar_pptx.py` (requiere `python-pptx`) |
| [../pitch.md](../pitch.md) y [../pitch-jurado.md](../pitch-jurado.md) | Guion de 5 minutos y respuestas a las preguntas difíciles |
| [../modelo.md](../modelo.md) | Detalle completo del modelo de riesgo 1.2.0 |
| [../arquitectura.md](../arquitectura.md) | Ruta de datos e inferencia, con diagrama |

## 1. Qué tiene la app hoy

| Pieza | Qué hace | Código |
|---|---|---|
| Modelo de riesgo | Limpia y valida los datos del reto (142 hallazgos trazados), calcula R = A × V × E de 0 a 100 por inmueble con su explicación, asigna medida (reubicar, mitigar, vigilar, comunicar), arma el plan por zona con costeo y meta (críticos de 110 a 5), capa oficial MinAmbiente × SGC y propagación | `server/datos/` |
| Web pública | «¿Tu dirección está en riesgo?»: cualquier dirección de Barranquilla, dentro / cerca / fuera de una zona, inscripción a alertas de la cuadra, reportes ciudadanos anónimos, preparación. Nunca muestra datos de un predio ni de un hogar | `web/src/landing/`, `server/api/publico.js` |
| App interna `/app` | Solo Prevención (y admin) y Campo, con login. Mapa, chat con comandos «/», plan por zona y territorial, alertas por lluvia y ciclo, predio por dirección, ciudadanía y campañas, base de conocimiento, configuración e integraciones | `web/src/`, `server/api/` |
| Alertas | Ciclo cada 15 min: analizar → medir → alertar (lluvia contra umbral por zona) → avisar. Modo prueba: solo a la lista blanca. Modo real: con aprobación humana. CAP 1.2 | `server/monitoreo/`, `server/notificaciones/` |
| Canales | SMS (SendBlue, ZommIA, Twilio), WhatsApp (línea oficial de Meta, sandbox de Twilio), llamada de Twilio que lee el aviso con la voz local de QVAC, agente ciudadano que contesta SMS y WhatsApp con QVAC | `server/canales/`, `server/notificaciones/` |
| Agente interno | Flujos con disparador, pasos, aprobación y envío para el equipo | `server/agente/` |
| IA con QVAC | Chat y explicaciones (Qwen3 1.7B local o Fabric del evento), embeddings y RAG (GTE-Large), rerank (BGE), voz a texto (Whisper), texto a voz (Supertonic), OCR (docTR), herramientas del agente | `server/ia/` |
| Planes y fichas | Plan por zona y plan territorial (acciones por proceso de la Ley 1523), ficha para la familia lista para imprimir; los PDF salen de la impresión del navegador | `server/datos/plan.js`, `server/datos/territorial.js`, `web/src/components/FichaFamilia.tsx` |
| Seguridad y roles | Usuarios locales en SQLite con scrypt, sesiones, CSRF, límite de intentos, contraseña temporal, auditoría, cabeceras; minimización por rol en la API (Ley 1581); `APP_HOST` separa la app en su subdominio | `server/auth/`, `docs/seguridad.md` |
| Apps | PWA instalable; Windows (Electron, arranca su propio servidor con QVAC local); Android (Capacitor, solo consulta pública) | `apps/escritorio`, `apps/movil`, `docs/apps.md` |
| Datos abiertos | datos.gov.co (UNGRD, IDEAM, DANE, Sisbén agregado) para validar el diseño; no entran al puntaje | `server/datos_abiertos/` |

## 2. Reproducir desde cero

Requisitos: Node.js 26 y unos 8 GB de RAM para el modelo local. Sin ninguna llave, la app funciona con los datos de muestra en una fecha fija.

```powershell
npm ci
npm --prefix web ci
npm --prefix web run build
node scripts/modelo.js
node scripts/verificar-contrato.js
npm test
$env:DEMO='1'; $env:QVAC_PROVEEDOR='local'; npm start
```

Abra http://localhost:4321 (web pública) y http://localhost:4321/app/ (app interna). Resultado de `npm test` el 10-dic-2026 en este PC: **249 pruebas, 249 pasan, 0 fallan**. En una copia nueva, hasta 3 se omiten solas porque necesitan los modelos de QVAC descargados o la app de Windows empaquetada. Los modelos base se descargan con `node scripts/modelos-qvac.js --descargar qwen3_1_7b gte_large`.

`node scripts/modelo.js` vuelve a escribir los entregables de `data/derivados/`. La única diferencia que puede aparecer al correrlo otro día es la fecha de corte en una línea de `registro_calidad.csv` (`fecha_corte: null` = hoy en `territorios/barranquilla.json`); las cifras no cambian.

## 3. Cómo comprobar que toda la IA es QVAC

El reto prohíbe las nubes de inferencia externas o de pago y permite dos vías: el SDK de QVAC en el dispositivo o QVAC Fabric, incluido el servidor que la organización ofrece a los equipos (punto 3 del PDF del reto). AlertMe usa las dos:

| Qué | Dónde corre |
|---|---|
| Texto del chat, resúmenes de zona e indicadores, decisión de herramientas | QVAC Fabric del evento si `QVAC_PROVEEDOR=fabric`; si no, o si Fabric falla, Qwen3 1.7B local |
| Todo lo que trae un inmueble (`INM-`), un hogar, teléfono, dirección o cédula | Siempre en el equipo (`aptaFabric` en `server/ia/fabric.js`) |
| Embeddings, rerank, voz a texto, texto a voz (incluido el audio de las llamadas), OCR | Siempre en el equipo con `@qvac/sdk` |
| SMS, WhatsApp, llamada | Los proveedores solo transportan el mensaje; ninguno genera texto ni voz |

Comprobaciones:

- `node --test test/sin-nube.test.js`: falla si aparece en dependencias o código un SDK o host de IA en la nube (OpenAI, Anthropic, Google, OpenRouter, Groq, Mistral, Cohere, Hugging Face, Replicate, Together, Bedrock, Azure OpenAI), si se llama un modelo con el AI SDK o si alguien importa `@ai-sdk/gateway` (viene con `ai@7`, inerte).
- `grep -rn "loadModel\|completion\|transcribe\|textToSpeech" server/ia`: todas las llamadas de inferencia salen de `@qvac/sdk` o de `server/ia/fabric.js`.
- Con el wifi apagado y `QVAC_PROVEEDOR=local`, el chat, la voz y el OCR siguen funcionando.

**Riesgo abierto que hay que cerrar antes de la demo:** el agente de WhatsApp configurado en ZommIA (`docs/prompt-agente-whatsapp.md`, en la rama `claude/flujo-alertas`) contesta con la IA de ZommIA, no con QVAC. Eso cuenta como inferencia en una nube cerrada. Debe apagarse y el WhatsApp debe entrar por el webhook de AlertMe (Meta o Twilio), donde contesta el agente con QVAC. Las llamadas con agente de voz de ZommIA ya están apagadas (`NOTIF_LLAMADAS_ZOMMIA=0`).

## 4. Secretos

- `.env` está en `.gitignore` y nunca se ha versionado. `.env.example` solo trae nombres de variables y valores por defecto.
- Revisión del 10-dic-2026 sobre **todo el historial de todas las ramas** (277 commits): ninguno de los valores del `.env` local (llaves de SendBlue, Meta, Twilio, QVAC Fabric, secreto del webhook, números de prueba) aparece en ningún commit ni archivo. La única coincidencia es `+14155238886`, el número público del sandbox de Twilio. Tampoco hay patrones de llaves conocidas (`zk_`, `EAA…`, `AC…`/`SK…` de Twilio, `sk-`, `AIza`, `ghp_`, `xox…`); los dos «EAA» que salen son imágenes en base64 de pruebas.
- `test/fixtures/tls/*.key` son llaves privadas **de prueba**, autofirmadas, generadas para probar el certificado fijado de Fabric (`fabric-prueba-fijado`). No protegen nada real.
- Las llaves que se pegaron en el chat (SendBlue, Meta, ngrok, QVAC) no están en el repositorio. Aun así, como pasaron por un chat, conviene **rotarlas** antes de abrir el repositorio.
- Para repetir la revisión: [scripts en la sección 7](#7-repetir-la-revisión-de-secretos).

## 5. Estado de las apps nativas

| App | Estado el 10-dic-2026 |
|---|---|
| Windows | Regenerada desde `main` 08c57a9 en este PC: `apps/escritorio/dist/AlertMe-0.1.0-win-x64.exe` (instalador NSIS, 151 MB), `.zip` (193 MB) y `win-unpacked/AlertMe.exe`. `node --test test/apps.test.js` pasa 5 de 5, incluida la prueba que abre la app empaquetada. Sin firma de código: Windows SmartScreen pide confirmar |
| Android | El APK no se puede compilar en este PC (no hay Java ni Android SDK). GitHub Actions termina en `startup_failure` con 0 trabajos en cada push desde el 9-dic, en todas las ramas: es la cuenta, no el flujo. El repositorio es privado; al hacerlo público (el reto lo pide) Actions es gratis y `android.yml` deja el `app-debug.apk` como artefacto |

## 6. Qué falta o depende de Dylan

| Qué | Por qué | Cómo |
|---|---|---|
| Hacer público el repositorio | El reto pide «repositorio abierto»; además destraba GitHub Actions (APK) | GitHub → Settings → General → Change visibility |
| Apagar el agente de IA de ZommIA en WhatsApp | Inferencia en nube cerrada (sección 3) | Panel de ZommIA; WhatsApp por Meta o Twilio hacia `/api/canales/…` |
| Rotar las llaves que pasaron por el chat | Higiene antes de abrir el repo | SendBlue, Meta, ngrok y pedir otra llave de Fabric si es posible; actualizar `.env` |
| `ZOMMIA_API_KEY` (opcional) | SMS por ZommIA | `.env` |
| `TWILIO_AUTH_TOKEN` y `NOTIF_VOZ_URL` | Llamada de alerta y WhatsApp de prueba por Twilio | `.env`; `NOTIF_VOZ_URL` es el origen HTTPS público del servidor |
| `NOTIF_WHATSAPP_PLANTILLA` aprobada por Meta | Avisar por WhatsApp sin que la persona escriba primero | Meta Business |
| Firma de código (opcional) | Que el instalador y el APK abran sin advertencias | Certificado de la entidad |
| HTTPS en la red local (opcional) | Instalar la PWA en celulares de la oficina | Caddy + mkcert (README) |

## 7. Repetir la revisión de secretos

Busca cada valor del `.env` local en todo el historial sin imprimirlo (Git Bash):

```bash
while IFS='=' read -r k v; do
  [[ "$k" =~ ^[A-Z_]+$ ]] || continue; v="${v%$'\r'}"; [ ${#v} -ge 8 ] || continue
  echo "$k: $(git log --all -p -S"$v" --format=%h | grep -cE '^[0-9a-f]{7,}$') commits"
done < .env
```

## 8. Licencias

- Código: MIT ([LICENSE](../../LICENSE)).
- Dependencias: todas con licencias permisivas (MIT, Apache-2.0, ISC, BSD) salvo MPL-2.0 (BlockNote y lightningcss, uso sin modificar) y OFL-1.1 (fuente Geist). `@qvac/sdk` es Apache-2.0.
- Datos: `data/sample/` son datos sintéticos de los mentores del reto. Las calles son © colaboradores de OpenStreetMap (ODbL). Datos abiertos de datos.gov.co con la licencia de cada conjunto.
- Modelos de QVAC: no van en el repositorio; se descargan con el SDK y conservan la licencia de cada modelo.
