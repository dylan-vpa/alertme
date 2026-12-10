# Flujo de alertas de punta a punta

AlertMe no solo muestra el mapa. Cada 15 minutos, y al arrancar, corre un ciclo con cuatro pasos:

1. **Analizar.** Toma los datos del reto ya validados y limpios: 910 inmuebles, 1.220 hogares, 14 zonas, 139 emergencias y 2.880 lecturas de lluvia.
2. **Medir.** Calcula las métricas del modelo R = A × V × E: inmuebles y personas por nivel, vulnerables en riesgo crítico y meta del plan.
3. **Alertar.** Compara la lluvia de la hora con el umbral de cada zona. La lluvia viene de Open-Meteo o, si el clima en tiempo real está apagado, de los datos de muestra en la fecha de la demo (por defecto el pico, 2026-09-20 13:00).
4. **Avisar.** Para cada zona en alerta prepara el aviso a hogares con la plantilla local y la envía:
   - **Modo prueba** (`NOTIF_MODO=prueba`): el aviso sale solo, pero **solo** a `NOTIF_NUMEROS_PRUEBA`, por cada canal configurado (SMS, WhatsApp, llamada). Ningún hogar recibe nada. No se repite la misma zona para la misma hora de lluvia, y cuenta en el tope diario (`NOTIF_TOPE_DIARIO`).
   - **Modo real:** nunca sale solo. El aviso queda para que una persona de Prevención lo apruebe, como siempre.

Código: [server/monitoreo/ciclo.js](../server/monitoreo/ciclo.js). En la app: panel **Ciclo de alertas**, con el botón «Correr el ciclo ahora».

## Canales y llaves

| Canal | Proveedor | Variables en `.env` | Dónde se sacan |
|---|---|---|---|
| SMS / iMessage | SendBlue | `NOTIF_PROVEEDOR_SMS=sendblue`, `SENDBLUE_API_KEY_ID`, `SENDBLUE_API_SECRET`, `SENDBLUE_FROM_NUMBER` | [dashboard.sendblue.com](https://dashboard.sendblue.com/company-signup) → Settings → API keys. La línea sale en el dashboard o con `GET https://api.sendblue.co/api/lines` |
| SMS y WhatsApp | ZommIA | `ZOMMIA_API_KEY` (empieza por `zk_`), `NOTIF_WHATSAPP_PLANTILLA` para WhatsApp | Cuenta de ZommIA (zommia.com). Su API se identifica como «Voice API» en `sales.ikoodi.com` |
| WhatsApp de prueba | Twilio (sandbox) | `NOTIF_PROVEEDOR_WHATSAPP=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_WHATSAPP=+14155238886` | Consola de Twilio → Messaging → Try it out → Send a WhatsApp message. Desde el celular, envíe `join <código>` al +1 415 523 8886 (dura 3 días). [Docs](https://www.twilio.com/docs/whatsapp/sandbox) |
| Llamada entrante | Twilio | `TWILIO_*` y `NOTIF_VOZ_URL` | Número de prueba de Twilio; «A call comes in» → `<origen>/api/canales/voz/entrante` |

Limitaciones de SendBlue en el plan gratis: `from_number` es obligatorio y solo se puede escribir a quien ya le escribió a la línea (y quedó como contacto). Si el destino no tiene iMessage, SendBlue cae a SMS. Su documentación no confirma la entrega a números de Colombia (+57); hay que probarla con el número real.

## Chat ciudadano por SendBlue

La persona le escribe a la línea de SendBlue y el agente ciudadano de AlertMe le responde por la misma línea. Usa QVAC: Fabric del evento o el modelo local.

1. Defina `SENDBLUE_WEBHOOK_SECRET` en `.env` con un texto largo al azar.
2. Exponga el servidor por HTTPS (por ejemplo con el proxy de la entidad o un túnel) y registre el webhook «receive» en SendBlue (Developer → Webhooks) con la URL `https://<origen>/api/canales/sendblue/entrante` y ese mismo secreto. SendBlue lo envía en la cabecera `sb-signing-secret`.
3. En modo prueba solo se contesta a `NOTIF_NUMEROS_PRUEBA`. El texto de la persona no se guarda y el número queda enmascarado en la bitácora.

Código: [server/notificaciones/sendblue-entrante.js](../server/notificaciones/sendblue-entrante.js).

## Tarjeta del predio por dirección

Panel **Predio por dirección**, solo para Prevención y Campo: se escribe «Calle 52 # 28-26» (también «cl 52 no 28-26») y salen los predios de esa dirección. Si no hay uno exacto, salen los más cercanos sobre la misma vía. «Abrir la tarjeta del predio» muestra el puntaje, qué lo sube, los hogares y la **ficha para la familia**, que se imprime. La web pública nunca muestra un predio: solo el barrio y la zona (Ley 1581). API: `GET /api/predios?direccion=`.

## Plan de prevención y acción territorial

Panel **Plan territorial** y `GET /api/plan/territorial`. Para cada zona:

- **Qué puede pasar.** Emergencias por año en 2015–2026 y la probabilidad de al menos una el próximo año, con un modelo de Poisson (P = 1 − e^−λ). También la lluvia mediana del día en que ocurrieron, las horas de septiembre de 2026 por encima del umbral y la población en riesgo crítico o alto.
- **Cuándo.** Emergencias por mes. En los datos se ven las dos temporadas de lluvias del Caribe: abril a junio y septiembre a noviembre.
- **Qué hacer.** Acciones con horizonte, responsable, meta e indicador, ordenadas por los tres procesos de la Ley 1523: conocimiento (visitas, monitoreo y umbral), reducción (mitigar y reasentar, con los costos del plan) y manejo (censo de evacuación de vulnerables, puntos de encuentro, avisos, simulacro, línea 123).

Fuentes: la Ley 1523 de 2012, la guía PMGRD de la UNGRD (2025), el Decreto 1807 de 2014, SGC 2016 e IDEAM 2017 (todas en `data/kb`). También la rendición de cuentas 2021 de Gestión del Riesgo de la Alcaldía de Barranquilla y notas de prensa sobre el plan de la temporada de lluvias y la alerta por arroyos. La proyección usa los datos sintéticos del reto y no es un pronóstico oficial.

## Cómo probarlo

```powershell
npm start
```

1. En `.env`: `NOTIF_MODO=prueba`, `NOTIF_NUMEROS_PRUEBA=+57XXXXXXXXXX` (su celular) y las llaves de al menos un canal (ver la tabla). Para usar un número distinto por canal: `NOTIF_NUMEROS_PRUEBA_SMS`, `NOTIF_NUMEROS_PRUEBA_WHATSAPP` y `NOTIF_NUMEROS_PRUEBA_LLAMADA`.
2. Si usa SendBlue, escriba primero desde su celular a la línea de SendBlue.
3. Abra la app, entre con Prevención y abra **Ciclo de alertas** → «Correr el ciclo ahora». Con la fecha de la demo, dos zonas pasan el umbral (ZI-06 y ZI-07) y le llega un aviso de prueba por cada canal configurado. Al volver a correrlo no se repite.
4. Abra **Predio por dirección** y escriba `Calle 52 # 28-26`.
5. Abra **Plan territorial**.

Pruebas automáticas: `node --test test/monitoreo.test.js`. Usan proveedores simulados y nunca envían nada.

## Llamada de alerta (Twilio + voz local)

Con `NOTIF_PROVEEDOR_LLAMADA=twilio`, la llamada de alerta la hace Twilio y solo lee el aviso dos veces, sin conversación. El audio lo genera este equipo con la voz local de QVAC (Supertonic) y Twilio lo pide en `NOTIF_VOZ_URL/api/canales/voz/audio/:id`. No usa la voz sintética ni el reconocimiento de Twilio, así que no hay inferencia en la nube. Necesita `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_LLAMADA` (o `TWILIO_FROM_SMS`) y `NOTIF_VOZ_URL` con HTTPS público. En prueba solo llama a `NOTIF_NUMEROS_PRUEBA_LLAMADA`.

## WhatsApp entrante por Meta

La línea oficial de Meta puede contestar con el agente ciudadano de AlertMe (QVAC), sin IA de terceros. Se activa con `NOTIF_PROVEEDOR_WHATSAPP=meta`, `META_WHATSAPP_PHONE_ID`, `META_WHATSAPP_TOKEN` y `META_WEBHOOK_VERIFY_TOKEN` (40 caracteres hex). La URL del webhook es `NOTIF_VOZ_URL/api/canales/meta/whatsapp/<META_WEBHOOK_VERIFY_TOKEN>`. Con `META_APP_SECRET` se exige además la firma `X-Hub-Signature-256`.

Para no tocar la app de Meta de otro servicio (por ejemplo ZommIA), se usa un desvío solo para el número: `POST /{PHONE_NUMBER_ID}` con `webhook_configuration.override_callback_uri`. Para volver al servicio original se manda `override_callback_uri` vacío.

## Telegram

1. En Telegram, abre @BotFather, envía `/newbot`, elige nombre y usuario, y copia el token.
2. En `.env`: `TELEGRAM_BOT_TOKEN=<token>` y reinicia el servidor.
3. Escríbele `/start` a tu bot: en modo prueba te contesta con tu id de chat.
4. Pon ese id en `TELEGRAM_CHATS_PRUEBA` y reinicia. Desde ahí el bot conversa con el agente ciudadano (QVAC) y te manda las alertas del ciclo.

Recibe con long polling, así que no necesita túnel ni URL pública.

## Notificaciones push

Web Push con llaves VAPID propias (`server/notificaciones/push.js`). Llegan aunque AlertMe esté cerrado, en Chrome, Edge, Firefox y en iPhone si AlertMe está agregado a la pantalla de inicio.

- **Equipo (Prevención):** botón «Activar notificaciones push» en la Bitácora de avisos. Reciben push cuando el ciclo genera una alerta nueva (prueba) o un aviso por aprobar (real), una vez por zona y hora, y pueden mandarse una prueba.
- **Ciudadanía:** en la landing, «Recibir alertas en este dispositivo» con su barrio, sin dar número. Reciben la alerta cuando Prevención aprueba un aviso de su zona. En modo prueba no se envía nada a la ciudadanía.
- Rutas: `GET /api/push/clave`, `POST /api/push/suscribir`, `POST /api/push/baja`, `POST /api/push/probar` (Prevención).

La app de escritorio (Electron) y la móvil (Capacitor) no admiten Web Push dentro de su vista web; ahí el botón no aparece. La móvil ya tiene avisos locales; un push nativo necesitaría Firebase Cloud Messaging.

## Túnel para webhooks y para usar la app desde el celular

`node --env-file=.env scripts/puerta-tunel.mjs` abre una puerta local (127.0.0.1:4420) delante del servidor. Los webhooks (SendBlue, Meta, voz de Twilio) pasan tal cual; todo lo demás se sirve como la app interna con login obligatorio, sin `X-Rol`, y con límite de peticiones por IP (600/min, 10 logins/min).

- Webhooks: `ngrok http 4420` (la URL va en `NOTIF_VOZ_URL` y en SendBlue/Meta).
- Red local (mismo wifi, sin túnel): `PUERTA_HOST=<IP del PC> PUERTA_PUERTO=4422 PUERTA_ESQUEMA=http node scripts/puerta-tunel.mjs` y abrir el puerto 4422 en el firewall solo para la subred local. Por http se usa y se agrega a la pantalla de inicio, pero sin push.
- App instalable en el iPhone: `cloudflared tunnel --url http://127.0.0.1:4420`. ngrok gratis pone una página de aviso que impide instalar la PWA; Cloudflare no. En Safari: Compartir → Agregar a pantalla de inicio. El push en iPhone solo funciona con la app instalada (iOS 16.4 o más).

## Correo (Resend)

El ciclo manda la alerta también por correo, con plantilla HTML (color por nivel, botón «Emergencia: llame al 123» y enlace opcional a AlertMe), una vez por aviso nuevo y solo a `NOTIF_CORREOS_PRUEBA`.

1. En resend.com › API Keys crea una llave y ponla en `.env` como `RESEND_API_KEY`.
2. `NOTIF_CORREOS_PRUEBA` = tu correo (el mismo de la cuenta de Resend si usas el remitente de prueba `onboarding@resend.dev`).
3. Para enviar a otros correos hay que verificar un dominio propio en Resend y cambiar `NOTIF_CORREO_REMITENTE`.

Prevención puede mandar un correo de prueba con `POST /api/canales/correo/probar`.
