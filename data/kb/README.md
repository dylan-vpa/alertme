# Base de conocimiento del chat

Normas, guías, planes y protocolos que el Asistente usa para responder y citar. Se editan desde la vista
**Base de conocimiento** (rol Prevención) o a mano en esta carpeta.

- Un archivo `.md` por documento. La cabecera entre `---` lleva los metadatos: `titulo`, `tipo`
  (norma, guia, plan, protocolo, metodologia, otro), `fuente`, `url`, `fecha`, `vigencia`
  (vigente, derogada, en_revision), `visibilidad` (`publica`: también Ciudadanía; `interna`: solo personal
  de la entidad), `activo` y `resumen`.
- `incluir: ruta/del/repo` toma el texto de otro archivo del repositorio (así no se duplica).
- Guardamos **resúmenes y fragmentos con su enlace**, no copias completas de documentos con derechos de autor.
  Las normas colombianas (leyes y decretos) son de libre reproducción.
- `_registro.jsonl` (quién, cuándo, qué), `_papelera/` y `_originales/` se crean al editar desde la API y no van a git.
