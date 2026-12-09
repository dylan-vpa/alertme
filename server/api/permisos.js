// Permisos en un solo lugar. Hoy el rol llega en la cabecera X-Rol (ver privacidad.js → rolDe);
// cuando exista el inicio de sesión, solo cambia rolDe/usuarioDe y estas reglas siguen igual.
//   funcionario = equipo de Prevención · campo = funcionario de campo · publico = Ciudadanía
import { ErrorHttp } from './http.js';

/** Qué rol puede hacer cada acción. `admin` queda reservado para cuando exista el login. */
export const PERMISOS = {
  kb_ver: ['funcionario', 'admin'],     // listar y leer la base de conocimiento completa (con internos)
  kb_editar: ['funcionario', 'admin'],  // subir, editar, desactivar, eliminar y reindexar
};

export const puede = (rol, accion) => (PERMISOS[accion] || []).includes(rol);

/** Lanza 403 si el rol de la petición no puede hacer la acción. */
export function exigir(ctx, accion) {
  if (!puede(ctx.rol, accion))
    throw new ErrorHttp(403, `Solo el equipo de Prevención puede ${accion === 'kb_ver' ? 'ver' : 'editar'} la base de conocimiento. Envíe la cabecera X-Rol: funcionario.`);
}

/** Quién hace el cambio (para el registro). Cabecera X-Usuario; sin login, se anota el rol. */
export function usuarioDe(req, rol) {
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
