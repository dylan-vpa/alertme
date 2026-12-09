// Errores de QVAC → mensaje amable en español y si vale la pena reintentar.
// Los errores del SDK cruzan un RPC con el worker, así que se reconocen por nombre (y por código), no por instanceof.

/** Una función de IA que no se puede usar ahora (modelo sin descargar, IA apagada…). La API responde 503. */
export class NoDisponible extends Error {
  constructor(motivo, extra = {}) {
    super(motivo);
    this.name = 'NoDisponible';
    this.status = 503;
    this.motivo = motivo;
    Object.assign(this, extra);
  }
}

/** La petición se canceló (el usuario pulsó «Detener» o cerró la conexión). */
export class Cancelado extends Error {
  constructor(parcial = '') { super('Generación cancelada'); this.name = 'Cancelado'; this.parcial = parcial; }
}

const TIPOS = {
  ContextOverflowError: { codigo: 'contexto', reintentar: 'recortar', mensaje: 'La pregunta y los documentos no cupieron en la memoria del modelo. Lo intento con menos contexto.' },
  WorkerCrashedError: { codigo: 'worker', reintentar: 'recargar', mensaje: 'El motor de IA local se detuvo de forma inesperada. Lo reinicio y lo intento de nuevo.' },
  WorkerShutdownError: { codigo: 'worker', reintentar: 'recargar', mensaje: 'El motor de IA local se estaba cerrando. Lo reinicio y lo intento de nuevo.' },
  WorkerStartupError: { codigo: 'worker', reintentar: 'recargar', mensaje: 'El motor de IA local no pudo arrancar.' },
  ModelHandleInvalidatedError: { codigo: 'modelo', reintentar: 'recargar', mensaje: 'El modelo se descargó de la memoria. Lo vuelvo a cargar.' },
  SessionInvalidatedError: { codigo: 'modelo', reintentar: 'recargar', mensaje: 'La sesión del modelo se perdió. La vuelvo a abrir.' },
  ModelRegistryBusyError: { codigo: 'ocupado', reintentar: 'esperar', mensaje: 'El registro de modelos está ocupado. Lo intento de nuevo en un momento.' },
  RequestRejectedByPolicyError: { codigo: 'ocupado', reintentar: 'esperar', mensaje: 'La IA local tiene demasiadas peticiones en cola. Intente de nuevo en unos segundos.' },
  DeadlineExceededError: { codigo: 'tiempo', reintentar: null, mensaje: 'La IA local tardó demasiado en responder.' },
  RequestValidationFailedError: { codigo: 'peticion', reintentar: null, mensaje: 'La petición a la IA local no es válida.' },
  AudioEncodeFailedError: { codigo: 'audio', reintentar: null, mensaje: 'No se pudo generar el audio.' },
  TextToSpeechStreamFailedError: { codigo: 'audio', reintentar: null, mensaje: 'No se pudo generar el audio.' },
  TranscriptionFailedError: { codigo: 'audio', reintentar: null, mensaje: 'No se pudo transcribir el audio. Hable más cerca del micrófono e intente de nuevo.' },
  InferenceCancelledError: { codigo: 'cancelado', reintentar: null, mensaje: 'Respuesta detenida.' },
  FabricError: { codigo: 'fabric', reintentar: 'esperar', mensaje: 'El servidor QVAC Fabric del evento no respondió bien.' },
  StreamEndedError: { codigo: 'worker', reintentar: 'recargar', mensaje: 'Se cortó la comunicación con el motor de IA local.' },
};

const nombreDe = (e) => {
  if (!e) return '';
  const n = e.name && e.name !== 'Error' ? e.name : e.constructor?.name;
  if (n && TIPOS[n]) return n;
  // Respaldo por texto (errores reconstruidos sin clase): p. ej. "context overflow", "worker crashed".
  const m = String(e.message || '');
  if (/context.*(overflow|exceed)|exceeds.*context/i.test(m)) return 'ContextOverflowError';
  if (/worker.*(crash|exit)/i.test(m)) return 'WorkerCrashedError';
  if (/cancell?ed/i.test(m)) return 'InferenceCancelledError';
  return n || '';
};

/** { codigo, mensaje, reintentar: 'recortar' | 'recargar' | 'esperar' | null, tipo } */
export function traducirError(e) {
  if (e instanceof NoDisponible) return { codigo: 'no_disponible', mensaje: e.motivo, reintentar: null, tipo: 'NoDisponible' };
  if (e instanceof Cancelado) return { codigo: 'cancelado', mensaje: 'Respuesta detenida.', reintentar: null, tipo: 'Cancelado' };
  const tipo = nombreDe(e);
  const t = TIPOS[tipo];
  if (t) return { ...t, tipo };
  return { codigo: 'desconocido', mensaje: 'La IA local tuvo un problema inesperado.', reintentar: null, tipo: tipo || 'Error' };
}

export const mensajeAmable = (e) => traducirError(e).mensaje;
export const esCancelacion = (e) => e instanceof Cancelado || nombreDe(e) === 'InferenceCancelledError';

/**
 * Ejecuta `fn(intento)` y, si falla con un error reintentable, hace UN reintento.
 * `antes(info)` se llama antes de reintentar (p. ej. recargar el modelo o recortar el contexto).
 * `puedeReintentar()` permite vetar el reintento (p. ej. si ya se mostró texto al usuario).
 */
export async function conReintento(fn, { antes = async () => {}, puedeReintentar = () => true, esperaMs = 800 } = {}) {
  try {
    return await fn(0);
  } catch (e) {
    const info = traducirError(e);
    if (!info.reintentar || esCancelacion(e) || !puedeReintentar(info)) throw e;
    console.warn(`[ia] ${info.tipo}: ${info.mensaje} (reintento)`);
    if (info.reintentar === 'esperar') await new Promise((ok) => setTimeout(ok, esperaMs));
    await antes(info);
    return await fn(1, info);
  }
}
