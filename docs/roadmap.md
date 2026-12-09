# Roadmap

Lo que sigue después del hackatón. El trabajo futuro del modelo (fragilidad del SGC, ronda hídrica, amenaza oficial por predio y lectores de fuentes abiertas por DIVIPOLA) está en `docs/pitch.md` y `docs/modelo.md`.

## Milestone «Omnicanal»

**Meta:** que AlertMe llegue a cada usuario por el canal que ya usa: PC, móvil (PWA o app), WhatsApp, Telegram, llamadas de voz y SMS.

**Proveedor de comunicaciones:** los canales de WhatsApp, Telegram, llamadas y SMS van **vía ZommIA**.

| Canal | Quién lo usa | Para qué |
|---|---|---|
| PC (web) | Equipo de prevención | Plan, mapa, indicadores y chat con IA local (lo que existe hoy) |
| Móvil (PWA o app) | Funcionario de campo | Registrar visitas técnicas desde el celular, con el checklist del inmueble |
| WhatsApp y Telegram | Ciudadanía | Consultar el nivel de riesgo de su barrio, qué hacer y si hay alerta activa |
| SMS y llamada automatizada | Familias en zona de riesgo | Recibir la alerta temprana CAP cuando la lluvia supera el umbral de su zona |

**Reglas que no cambian con los canales:**

- **Ley 1581 de 2012.** Los mensajes dirigidos a un hogar solo van a quien tiene `acepta_notificaciones = True`. Las alertas generales por zona no llevan esa restricción.
- **Roles.** Cada canal respeta el rol: la ciudadanía solo recibe agregados por zona o barrio, nunca datos de un hogar.
- **La alerta sale del estándar CAP 1.2** que ya genera `GET /api/alertas/lluvia/cap`. El canal solo la entrega.
- **La IA sigue siendo local.** Las respuestas por WhatsApp o Telegram las redacta QVAC en el equipo de la entidad. Por el canal pasa el mensaje, no la base de datos.

**Punto de partida en el código:**

- `POST /api/notificaciones/simular` ya separa a quién se envía, a quién se omite por consentimiento y por qué canal (WhatsApp, SMS, llamada o visita presencial, según `hogares.csv`). Hoy no envía nada. El milestone reemplaza la simulación por el envío real.
- El chat ya entiende comandos de ciudadanía (`barrio`, `lluvia`, `indicadores`) y de campo (`visitas`, `reviso`). Son la base de las conversaciones por WhatsApp y Telegram.

**Por definir con ZommIA y la entidad:** la integración técnica de cada canal, los costos, los números o cuentas oficiales de la alcaldía y el registro de entregas para auditoría.

### Apps (checkpoint posterior)

Solo está mapeado: no se construye en el hackatón.

| App | Estado | Cómo |
|---|---|---|
| **PWA** | Ya existe | `web/public/manifest.webmanifest` y `web/public/sw.js`. El service worker solo cachea el shell (`/`, `index.html`, manifest y favicon); los datos siguen viniendo de la API local |
| **PC nativa** | Por hacer | **Electron**: empaqueta el mismo front React y el servidor Node con QVAC dentro. Todo corre en el equipo, sin internet. Instaladores para Windows y Mac |
| **Móvil nativa** | Por hacer | **Expo / React Native** con MapLibre para React Native. Reúsa los tipos, el contrato de la API y la lógica de intenciones del chat |

**QVAC en móvil** (documentación del SDK v0.26, `docs.qvac.tether.io/sdk/platform-support` y `/sdk/js-ts-sdk`, revisada el 9 de diciembre de 2026):

- QVAC corre en Node.js y en Expo: requiere Expo SDK 58 o superior, `react-native-bare-kit` y `npx expo prebuild` con el plugin `@qvac/sdk/expo-plugin`.
- **Android: solo dispositivos físicos** («No Android emulators»), Android 10 o superior, arm64, con Vulkan u OpenCL.
- **iOS:** iOS 17 o superior, arm64 con Metal. La tabla de compatibilidad admite dispositivos y simuladores, pero la guía de instalación compila sobre un dispositivo físico. Para pruebas, usar dispositivo físico.
- Falta medir si Qwen3 1.7B cabe y responde a tiempo en un celular de gama media; quizá haga falta un modelo más pequeño.

**Código compartido** entre web, PC y móvil:

- El contrato de datos y de la API (`contrato/CONTRATO.md`) y sus tipos.
- La lógica del modelo de riesgo, el plan y la propagación (`server/datos/`) como paquete común, para que las tres apps calculen igual.
- Las intenciones del chat y los comandos «/».

## IA local: después del hackatón

Pendiente, sin construir todavía:

- **Visión (foto de la vivienda).** El funcionario de campo toma una foto y un modelo de visión de QVAC sugiere material, estado estructural y si hay muro de contención, para precargar la visita técnica (que sigue revisándola una persona). Falta elegir el modelo, medir su tamaño y su tiempo en CPU y definir qué pasa con la foto (hoy no se guarda nada).
- **Índice vectorial de QVAC** (`createVectorIndex` / `loadVectorIndex`). Hoy los embeddings viven en un JSON (`data/derivados/embeddings_cache.json`) y la búsqueda recorre todos los vectores. Con el índice de QVAC la búsqueda escala a una base de conocimiento mucho más grande.
- **Apps nativas** (ver «Apps»): **Electron** para PC, con el servidor Node y QVAC dentro (voz, OCR y reranking funcionan igual que en el servidor), y **Expo** para móvil, donde la voz podría correr en el propio teléfono.
- **Inferencia P2P (que otro equipo use la IA de este PC).** Revisado en el SDK 0.26 (`startRpcServer`, `discoverRpcServers`, `@qvac/ggml-rpc-server`, `registerRpcServerProvider`) el 9 de diciembre de 2026: **no es viable hoy** para lo que queremos.
  - El RPC de QVAC es el backend RPC de GGML: el servidor **presta cómputo** (sus dispositivos) y el cliente **carga el modelo con sus propios pesos** (`loadModel` en el cliente, con `rpcServers` y `devices`). No sirve para que este PC tenga los modelos y otro equipo, sin modelos, infiera contra él.
  - El listener **no tiene autenticación** y atiende un cliente a la vez; fuera de loopback exige `allowNonLoopbackHost: true` y una red de confianza. Con `cache: true`, cualquiera que se conecte puede escribir en disco.
  - Requiere **reconstruir el worker** con `rpcServerProvider: '@qvac/sdk/ggml-rpc-server/provider'` en `qvac.config.json` (`qvac bundle`); el worker que trae el paquete no lo registra.
  - El descubrimiento usa Hyperswarm (conexiones de red reales) y los ejemplos usan `device: 'gpu'`; en este equipo la GPU integrada hace caer el worker.
  - En el SDK 0.26 no hay inferencia delegada (un par que reciba peticiones de `completion` y devuelva tokens). Lo que sí funciona hoy para usar la IA de este PC desde otro equipo de la red: abrir la app web servida por este mismo servidor.
  - Por eso no se implementó `QVAC_P2P`; la card QVAC muestra «Nodo QVAC: este equipo · P2P apagado». Revisar cuando el SDK publique inferencia delegada.
- **Túnel Holesail para abrir la app desde un celular (sin nube).** Evaluado el 9 de diciembre de 2026: **no se implementó para la demo**.
  - Uso: `holesail --live 4321` (npm `holesail` 2.4.4, AGPL-3.0; dependencias GPL-3 y MIT). Privado por defecto: solo entra quien tenga la clave `hs://s000…`, así que tratarla como una llave SSH. La CLI imprime la clave completa al arrancar; habría que usar la API con `log:false` y leer la clave de `.env`.
  - **Bloqueo en este PC:** Smart App Control de Windows bloquea los módulos nativos sin firmar (`udx-native.node`, `bare-tty`). La única ruta que carga es la API bajo el runtime Bare que trae QVAC, y no se ha probado contra la red real.
  - **Celular:** hay que instalar la app **Holesail Go** (Android e iOS). No existe un puente web oficial: un gateway HTTP público sería justo la nube que queremos evitar.
  - **Red:** se descubren a través del DHT público de Hyperswarm (`node1-3.hyperdht.org`). El tráfico HTTP va cifrado de punta a punta y directo entre los dos equipos; ninguna inferencia ni dato de la app pasa por terceros. No hay relay: con datos móviles (CGNAT) puede no conectar, así que conviene usar la misma Wi-Fi.
  - **En la app:** login, cookies y CSRF funcionan sin cambios (`http://127.0.0.1:4321` del lado del celular, mismo origen; `COOKIE_SEGURA` apagado). Pero el tráfico del túnel llega como local, así que **con `DEMO=1` quedaría abierto el cambio de rol sin login**. Antes de habilitarlo: un listener aparte para el túnel con `demo:false` (o que `npm run tunel` se niegue si el servidor está en modo demo). Además, la auditoría y el límite de intentos verían a todos como `127.0.0.1`.
  - Plan (≈2 h con prueba real): `scripts/tunel.js` + clave en `.env` enmascarada + `data/tunel/estado.json` para la card «Nodo: este PC · túnel Holesail activo (privado)».
- **Descarga de modelos con aprobación**: hoy `node scripts/modelos-qvac.js --descargar <id>`; después, un botón en Configuración con el tamaño a la vista.

## Construcciones nuevas desde imágenes satelitales o de drones

Hoy las construcciones nuevas salen del dato `anio_construccion_aprox` (41 de 2026 en zonas de amenaza, 30 sin visita técnica). La regla **R2 las manda a «vigilar»**: visita técnica y control de ocupación antes de cualquier inversión. El paso siguiente es detectarlas sin esperar a que alguien las registre. Se compararían dos fechas de imágenes sobre los polígonos de amenaza:
- **Sentinel-2:** 10 m, libre, cada 5 días, sirve para ver cambios de cobertura.
- **Planet:** mayor resolución, de pago.
- **Vuelos de dron de la alcaldía:** centímetros, para confirmar.

Un techo nuevo dentro de una zona de amenaza alta crearía un inmueble candidato con la alerta «construcción nueva sin visita», que entra directo a «vigilar» (R2) y a la cola de visitas técnicas. Así el control urbano llega antes de que la ocupación se consolide, que es cuando todavía es barato evitar el riesgo. Nada de esto está implementado: requiere elegir la fuente de imágenes, un modelo local de detección de cambios (que corra en el equipo, como el resto de la IA) y validar los falsos positivos con visitas reales.
