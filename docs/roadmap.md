# Roadmap

Lo que sigue después del hackatón. El trabajo futuro del modelo (fragilidad del SGC, ronda hídrica, amenaza oficial por predio y lectores de fuentes abiertas por DIVIPOLA) está en `docs/pitch.md` y `docs/modelo.md`.

## Milestone «Omnicanal»

**Meta:** que Territorio Previene llegue a cada usuario por el canal que ya usa: PC, móvil (PWA o app), WhatsApp, Telegram, llamadas de voz y SMS.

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
