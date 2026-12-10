# Guía de uso por rol

Cómo se usa AlertMe en el día a día. Qué ve cada rol y por qué: [seguridad.md](seguridad.md) y [api.md](api.md#roles-y-privacidad-ley-1581-de-2012).

## Entrar

1. Arranque el servidor con `npm start` (sin `DEMO=1`).
2. Abra http://localhost:4321/app/login y escriba su usuario y su contraseña.
3. La primera vez, o después de un restablecimiento, la app pide cambiar la contraseña temporal. Mínimo 10 caracteres.
4. Para salir o cambiar la contraseña después, use el menú de su nombre en la barra superior.

La app (`/app`) es solo para el equipo: Prevención y Campo. Sin sesión lleva al ingreso. La ciudadanía no necesita usuario: usa la página pública en http://localhost:4321 y los canales de SMS, WhatsApp y llamada.

La página pública no enlaza a la app por ningún lado. En producción la app vive en su propio subdominio (`APP_HOST`, por ejemplo `app.alertme.gov.co`): el equipo entra escribiendo esa dirección, y en el dominio público `/app` y `/login` responden 404. Para probarlo en este equipo:

```powershell
$env:APP_HOST='app.localhost:4321'; npm start
```

Luego abra http://app.localhost:4321 (lleva al ingreso de la app) y http://localhost:4321 (solo la web pública; `/app` da 404). Los navegadores resuelven `*.localhost` a este equipo sin tocar el archivo hosts.

## La pantalla

- **Chat al centro.** Se pregunta en lenguaje natural («¿Qué pasa si llueve 47 mm?», «Abre el plan de ZI-06») o con comandos «/» (`/plan ZI-06`, `/lluvia 47`, `/indicadores`, `/mapa`…).
- **Mapa a la derecha.** El selector de capas cambia entre Riesgo, Clima (lluvia pronosticada de Open-Meteo) y Puntos de alerta. Al tocar un punto se abre su panel.
  - El ícono del mapa en la barra superior lo **abre y lo cierra**; cerrado, el chat queda solo y centrado.
  - Los botones a la izquierda de las capas lo **maximizan** (ocupa el lugar del chat) o lo cierran. `/mapa` y «Mapa» en Ctrl+K lo vuelven a mostrar.
  - La app recuerda cómo lo dejó.
- **Ventanas flotantes.** Plan (pestañas Por zona y Territorial), Indicadores, Alertas (pestañas Por lluvia y Ciclo de alertas), Lista priorizada, Campañas y Ciudadanía se abren desde los íconos de la barra superior. Calidad de datos está en Configuración; la búsqueda de predio por dirección, dentro de Ciudadanía, y la prueba del agente ciudadano, dentro de Campañas. Todas se abren también con **Ctrl+K** o desde el chat, como ventanas sobre el chat y el mapa. No bloquean: se pueden tener varias abiertas y seguir usando el chat.
  - **Mover:** arrastre la barra de título, o enfoque el botón de mover (⋯) y use las flechas (Mayús para pasos largos).
  - **Tamaño:** arrastre los bordes o la esquina inferior derecha, o enfoque la esquina y use las flechas.
  - **Minimizar** la manda a la barra de abajo, de donde se restaura. **Maximizar** (o doble clic en la barra) llena el espacio; otra vez la restaura.
  - La que se toca pasa al frente. Cada ventana recuerda su posición y tamaño en ese navegador.
  - **Esc** cierra la ventana con el foco. En el celular se ven como una hoja inferior con pestañas.
- **Conversaciones.** En la barra lateral: nueva, buscar, renombrar, fijar y borrar. Cada conversación guarda sus paneles.

## Prevención (`prevencion` y `admin`)

- **Priorizar:** la Lista priorizada ordena los inmuebles por puntaje. Al tocar uno se ve el desglose del riesgo y su explicación con IA.
- **Planear:** Plan por zona muestra la medida (reubicar, mitigar, vigilar o comunicar), la cobertura, el costo y la meta. Indicadores compara los críticos de hoy con los que quedan después del plan.
- **Lluvia y alertas:** Alerta por lluvia cruza el pronóstico con el umbral de cada zona y descarga la alerta CAP 1.2.
- **Campañas y alertas** (panel con el ícono de megáfono, o «campañas» en Ctrl+K):
  - **Plantillas** de SMS, WhatsApp y guion de llamada, de dos tipos: alertas (alerta temprana urgente, preventiva y fin de alerta) y campañas de prevención (temporada de lluvias, arroyos limpios, grietas y laderas, quemas). Se editan con datos entre llaves que se llenan por barrio: `{barrio}`, `{nivel}`, `{zonas}`, `{lluvia_mm_h}`, `{accion}`… Las de fábrica se pueden restaurar.
  - **Enviar:** se eligen barrios (o los de una zona) y canales. La app cuenta los inscritos y los hogares con consentimiento, prepara un borrador con la vista previa real de cada canal y una persona con sesión lo aprueba. Sin la llave del proveedor dice «Falta configurar ZommIA» y no envía nada.
  - **Alerta temprana urgente:** arriba del panel aparecen las zonas con lluvia real (Open-Meteo) sobre su umbral. «Preparar alerta urgente» llena los barrios, los tres canales y la plantilla urgente (la llamada va primero).
- **Agente ciudadano** (panel con el ícono de mensajes): pruebe lo que AlertMe le responde a la ciudadanía por SMS, WhatsApp o llamada (menú por teclado). No envía nada.
- **Avisos a hogares:** se prepara un borrador desde el chat («Prepara un aviso por SMS para ZI-01») o desde el panel. Siempre lo aprueba una persona con sesión. Sin `ZOMMIA_API_KEY` la app muestra «Falta configurar» y no envía nada.
- **Configuración** (al pie de la barra lateral):
  - **Servicios:** estado de QVAC, Fabric del evento o este equipo, mensajería y datos abiertos.
  - **Base de conocimiento:** documentos que el chat puede citar.
  - **Agente:** flujos automáticos. Cada uno tiene un disparador (lluvia o una hora fija), condiciones, pasos, una aprobación humana, el envío, los destinatarios y los mensajes.
    - Se ven en un **lienzo**, de arriba abajo, con las ramas reales: «no se cumplen» termina sin aviso y la aprobación puede rechazar el aviso o dejarlo vencer (30 min). A la izquierda del envío están a quién le llega y qué dice.
    - Toque un bloque (o enfóquelo y pulse Enter) para editarlo. Los bloques se arrastran, y la posición se recuerda en ese navegador; «Ordenar» los vuelve a acomodar.
    - Cada paso se activa, se salta o se quita desde su bloque. «Agregar paso» lo pone en su lugar, porque el orden es fijo: calcular → filtrar → priorizar → redactar → aprobar → enviar. En los avisos a hogares la aprobación no se puede quitar.
    - «Pantalla completa» muestra todo el flujo, y «Lista» muestra los mismos bloques en un riel.
    - Nada cambia hasta «Guardar cambios». «Vista previa» muestra qué pasaría ahora con el clima real, sin enviar nada, y cada versión queda en un historial que se puede restaurar.
- **Campo:** revisa las visitas y las fotos que registra el equipo de Campo. No recalculan el modelo hasta que Prevención las acepta.

### Ciudadanía e integraciones

- **Panel Ciudadanía** (ícono de personas arriba o Ctrl+K «Ciudadanía»; lo ven Prevención y admin): quién se inscribió a las alertas desde la página pública (dirección o barrio, zona, exposición, canal y teléfono enmascarado) y cuántas consultas de riesgo se hicieron, por día, por forma de buscar, por resultado y por zona. Las consultas son conteos anónimos.
- **Configuración → Integraciones**: la fecha y hora exactas de los datos de muestra, y los interruptores de las APIs en tiempo real (lugares, lluvia). «Probar conexión» hace una consulta real. Las llaves se escriben en `.env`, nunca en la pantalla.

## Admin

Todo lo de Prevención, más **Usuarios** en la barra lateral:

- **Crear:** se escribe usuario, nombre y rol (`prevencion`, `campo` o `admin`). La app muestra la contraseña temporal una sola vez, para entregarla en persona.
- **Restablecer contraseña:** da otra temporal y cierra las sesiones de esa persona.
- **Cambiar el rol o desactivar:** se aplica de inmediato, porque cierra sus sesiones. Siempre queda al menos un admin activo.
- **Auditoría:** ingresos, fallos, bloqueos y cambios, con fecha e IP.

Si se pierde el acceso de admin, recupérelo en la terminal del servidor:

```powershell
node scripts/crear-admin.js <usuario>
```

## Campo (`campo`)

- Ve los inmuebles con sus datos físicos y **solo conteos** de personas. No ve hogares, teléfonos ni SISBÉN.
- Desde el chat: «¿Qué reviso en INM-00352?» o `/visitas`.
- Registra visitas técnicas y fotos con ubicación. Quedan pendientes hasta que Prevención las revisa.
- Ve el clima por zona para planear el recorrido.

## Ciudadanía (sin login, fuera de la app)

La portada pregunta «¿Su dirección está en riesgo?». Se puede escribir cualquier dirección de Barranquilla («Calle 35 # 43-10»), un sitio («Estadio Metropolitano»), un barrio, tocar cualquier punto del mapa o usar «Usar mi ubicación». El punto queda marcado con un pin y la página dice si está dentro, cerca o fuera de una zona de amenaza, qué tan cerca pasa un arroyo y qué hacer. «Recibir alertas aquí» inscribe el celular para esa cuadra. La barra superior recuerda que es una demo con datos sintéticos y la fecha de esos datos.

- **Página pública** (`/`): escribe su dirección o su barrio y ve su nivel de riesgo, si hay alerta por lluvia y qué hacer antes y durante. Desde ahí se inscribe a las alertas (SMS, WhatsApp o llamada) y hace reportes. Solo ve cifras agregadas, nunca datos de una vivienda o un hogar.
- **SMS y WhatsApp:** recibe las alertas y campañas que aprueba Prevención, y puede escribirle al agente: «AYUDA», «RIESGO» y su barrio o su dirección, «ALERTA», «INUNDACION», «DESLIZAMIENTO», «INCENDIO» o su pregunta. «BAJA» borra su número.
- **Llamada:** al llamar oye un menú con voz generada en este equipo: 1 riesgo y alerta de su barrio, 2 inundación, 3 deslizamiento, 4 incendio, 9 repetir. Requiere Twilio (ver [integracion.md](integracion.md)).
- Si hay peligro para la vida, el agente siempre responde primero: llame al 123.

## La IA

El texto lo genera **QVAC Fabric del evento**, con el modelo local Qwen3 1.7B de respaldo. Lo que nombra una vivienda o un hogar se responde siempre en este equipo. Si Fabric no responde, la app sigue funcionando con el modelo local: tarda más, pero no se detiene. Detalle en el [README](../README.md#ia-qvac-fabric-y-local).
