// Permisos en un solo lugar. El rol de datos y el usuario salen de la sesión (server/auth: admin y
// prevencion → funcionario, campo → campo; sin sesión, publico). X-Rol solo cuenta con DEMO=1.
//   funcionario = equipo de Prevención · campo = funcionario de campo · publico = Ciudadanía
import { ErrorHttp } from './http.js';

/** Qué rol de datos puede hacer cada acción (el usuario admin entra como `funcionario`). */
export const PERMISOS = {
  kb_ver: ['funcionario', 'admin'],     // listar y leer la base de conocimiento completa (con internos)
  kb_editar: ['funcionario', 'admin'],  // subir, editar, desactivar, eliminar y reindexar
  fotos: ['funcionario', 'admin', 'campo'],
  reportar: ['funcionario', 'admin', 'campo', 'publico'],
  notificaciones: ['funcionario', 'admin'],
  notificaciones_entrantes: ['twilio'],
  clima_zonas: ['funcionario', 'campo', 'admin'],
  clima_publico: ['funcionario', 'campo', 'publico', 'admin'],
  datos_abiertos: ['funcionario', 'admin'],
  casos: ['funcionario', 'admin'],         // subir, ver, comparar y borrar casos por muestra
  escenarios: ['funcionario', 'admin', 'campo'], // panel Escenarios: presupuesto solo Prevención; proyección también Campo
  finanzas: ['funcionario', 'admin'], // apartado financiero: costos, etapas e inversión por año (Prevención)
  conversaciones: ['funcionario', 'admin', 'campo', 'publico'], // cada quien ve solo las suyas (dueño y rol en server/conversaciones)
};

export const puede = (rol, accion) => (PERMISOS[accion] || []).includes(rol);

/** Lanza 403 si el rol de la petición no puede hacer la acción. */
export function exigir(ctx, accion) {
  if (puede(ctx.rol, accion)) return;
  if (accion === 'fotos') throw new ErrorHttp(403, 'Las fotos son de uso interno del equipo de Campo y Prevención.');
  if (accion === 'notificaciones_entrantes') throw new ErrorHttp(403, 'Firma de Twilio inválida.');
  if (accion === 'notificaciones') throw new ErrorHttp(403, 'Solo el equipo de Prevención puede gestionar los avisos.');
  if (accion === 'clima_zonas') throw new ErrorHttp(403, 'El mapa de clima es para los equipos de Prevención y Campo. Consulte el clima público por barrio o zona.');
  if (accion === 'casos') throw new ErrorHttp(403, 'Los casos por muestra son para el equipo de Prevención.');
  if (accion === 'finanzas') throw new ErrorHttp(403, 'El apartado financiero es para el equipo de Prevención.');
  if (accion === 'escenarios') throw new ErrorHttp(403, 'Los escenarios del plan son para los equipos de Prevención y Campo.');
  if (accion === 'datos_abiertos') throw new ErrorHttp(403, 'El contexto de datos abiertos es para el equipo de Prevención.');
  if (accion === 'kb_ver' || accion === 'kb_editar')
    throw new ErrorHttp(403, `Solo el equipo de Prevención puede ${accion === 'kb_ver' ? 'ver' : 'editar'} la base de conocimiento. Inicie sesión con un usuario de Prevención o admin.`);
  throw new ErrorHttp(403, 'Este rol no tiene permiso para esta acción.');
}

/**
 * Quién hace el cambio (para el registro). Con sesión, el usuario de la sesión (server/auth lo deja en
 * `req.usuario`); la cabecera X-Usuario no puede suplantarlo. Sin sesión (solo modo demo), X-Usuario o el rol.
 */
export function usuarioDe(req, rol) {
  if (req.usuario) return { usuario: req.usuario.usuario, rol };
  const u = String(req.headers['x-usuario'] || '').replace(/[^\p{L}\p{N} ._@-]/gu, '').trim().slice(0, 60);
  return { usuario: u || rol, rol };
}

/**
 * ¿Puede este rol ver este documento del corpus del chat?
 *  - publico (Ciudadanía): solo lo marcado público (cifras agregadas y documentos de la base con visibilidad pública).
 *  - campo: lo público y también los documentos internos de la base (protocolos), nunca fichas de inmuebles.
 *  - funcionario: todo.
 */
export function puedeVerDoc(rol, d) {
  if (d.publico) return true;
  if (rol === 'funcionario' || rol === 'admin') return true;
  return rol === 'campo' && d.tipo === 'kb';
}
