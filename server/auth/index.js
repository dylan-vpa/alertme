// Login, sesiones y administración de usuarios. Todo local: SQLite + scrypt, sin proveedor externo.
//
// Roles de usuario → rol de datos que usan las rutas de server/api (los 403 de Ley 1581 no cambian):
//   admin → funcionario (+ vista Usuarios y auditoría) · prevencion → funcionario · campo → campo.
// Ciudadanía (`publico`) no necesita login. Sin sesión el rol es `publico`; la cabecera X-Rol solo
// cuenta en modo demo (DEMO=1), apagado por defecto.
//
// Variables: AUTH_DB (data/auth/auth.db), SESION_HORAS (8), DEMO=1, COOKIE_SEGURA=1 (cookie Secure detrás de HTTPS),
// ADMIN_USUARIO / ADMIN_NOMBRE / ADMIN_CLAVE (opcional, en .env: crea el primer admin si no hay ninguno).
import { abrirAlmacen, ROLES_USUARIO, normalizarUsuario } from './almacen.js';
import { verificarClave, validarClaveNueva, claveTemporal } from './claves.js';
import { crearRouter, json, leerBody, ErrorHttp } from '../api/http.js';
import { rolDe } from '../api/privacidad.js';

export const COOKIE = 'tp_sesion';
export const COOKIE_CSRF = 'tp_csrf';
const ROL_DATOS = { admin: 'funcionario', prevencion: 'funcionario', campo: 'campo' };
const VENTANA_MS = 15 * 60 * 1000;
const MAX_FALLOS_USUARIO = 5;
const MAX_FALLOS_IP = 30;
const RE_USUARIO = /^[a-z0-9._-]{3,40}$/;

const activo = (v) => ['1', 'true', 'si', 'sí', 'on'].includes(String(v ?? '').trim().toLowerCase());

export function leerCookies(req) {
  const out = {};
  for (const par of String(req.headers.cookie || '').split(';')) {
    const i = par.indexOf('=');
    if (i > 0) out[par.slice(0, i).trim()] = decodeURIComponent(par.slice(i + 1).trim());
  }
  return out;
}

const ipDe = (req) => req.socket?.remoteAddress || 'desconocida';

export function crearAuth({
  archivo, demo = activo(process.env.DEMO) || activo(process.env.AUTH_DEMO),
  duracionMs = (Number(process.env.SESION_HORAS) || 8) * 3600 * 1000,
  cookieSegura = activo(process.env.COOKIE_SEGURA), origenes = [], ahora = () => Date.now(),
} = {}) {
  const almacen = abrirAlmacen(archivo);
  almacen.purgarVencidas(ahora());
  const intentos = new Map();

  const cookie = (nombre, valor, { httpOnly = true, maxAge } = {}) =>
    `${nombre}=${encodeURIComponent(valor)}; Path=/; SameSite=Lax${httpOnly ? '; HttpOnly' : ''}${cookieSegura ? '; Secure' : ''}${maxAge != null ? `; Max-Age=${maxAge}` : ''}`;
  const borrarCookies = (res) => res.setHeader('Set-Cookie', [cookie(COOKIE, '', { maxAge: 0 }), cookie(COOKIE_CSRF, '', { httpOnly: false, maxAge: 0 })]);

  // ---------- límite de intentos
  function reservarIntento(usuario, ip) {
    const corte = ahora() - VENTANA_MS;
    const limites = [[`u:${usuario}`, MAX_FALLOS_USUARIO], [`ip:${ip}`, MAX_FALLOS_IP]];
    const registros = limites.map(([clave, max]) => {
      const registro = intentos.get(clave) ?? { enCurso: 0, fallos: [] };
      registro.fallos = registro.fallos.filter((marca) => marca > corte);
      return { clave, max, registro };
    });
    if (registros.some(({ registro, max }) => registro.enCurso + registro.fallos.length >= max)) return null;
    for (const { clave, registro } of registros) {
      registro.enCurso++;
      intentos.set(clave, registro);
    }
    return (valido) => {
      for (const { clave, registro } of registros) {
        registro.enCurso--;
        if (valido === false) registro.fallos.push(ahora());
        if (valido === true && clave === `u:${usuario}`) registro.fallos = [];
        if (!registro.enCurso && !registro.fallos.length) intentos.delete(clave);
      }
    };
  }

  /** Contexto de la petición: rol de datos, usuario y sesión. `vencida`: trajo cookie de una sesión que ya no sirve. */
  function contexto(req) {
    const t = leerCookies(req)[COOKIE];
    if (t) {
      const s = almacen.sesion(t);
      const u = s && s.expira_en > ahora() && almacen.porId(s.usuario_id);
      if (u && u.activo) {
        // Con la clave temporal pendiente de cambio solo puede cambiarla: mientras tanto ve lo público.
        const rol = u.debe_cambiar ? 'publico' : ROL_DATOS[u.rol];
        const usuario = almacen.publico(u);
        req.usuario = usuario; // para el registro de cambios de otras rutas (permisos.js → usuarioDe)
        return { rol, usuario, sesion: s, token: t, vencida: false };
      }
      if (s) almacen.cerrarSesion(t);
      return { rol: 'publico', usuario: null, sesion: null, vencida: true };
    }
    return { rol: demo ? rolDe(req) : 'publico', usuario: null, sesion: null, vencida: false };
  }

  const esAdmin = (ctx) => ctx.usuario?.rol === 'admin' && !ctx.usuario.debe_cambiar;
  const soloAdmin = (ctx) => {
    if (!ctx.usuario) throw new ErrorHttp(401, 'Inicie sesión como administrador.');
    if (!esAdmin(ctx)) throw new ErrorHttp(403, 'Solo el administrador puede gestionar usuarios.');
  };
  const quien = (ctx) => ctx.usuario?.usuario ?? null;

  // Primer admin desde .env (opcional; lo normal es `node scripts/crear-admin.js`). Debe cambiar la clave al entrar.
  if (process.env.ADMIN_USUARIO && process.env.ADMIN_CLAVE && almacen.adminsActivos() === 0) {
    const u = normalizarUsuario(process.env.ADMIN_USUARIO);
    if (RE_USUARIO.test(u) && !validarClaveNueva(process.env.ADMIN_CLAVE) && !almacen.buscar(u)) {
      almacen.crear({ usuario: u, nombre: process.env.ADMIN_NOMBRE || u, rol: 'admin', clave: process.env.ADMIN_CLAVE, debeCambiar: true })
        .then(() => { almacen.auditar(null, 'admin_inicial', u, { origen: '.env' }); console.log(`[auth] admin inicial "${u}" creado desde .env (debe cambiar la clave al entrar)`); })
        .catch((e) => console.error('[auth] no se pudo crear el admin inicial', e));
    } else console.warn('[auth] ADMIN_USUARIO/ADMIN_CLAVE no válidos (usuario 3-40 caracteres a-z0-9._-, clave de 10 o más)');
  }

  // ---------- rutas
  const r = crearRouter();
  const yo = (ctx) => ({
    autenticado: !!ctx.usuario, usuario: ctx.usuario, rol: ctx.rol, demo,
    admin: esAdmin(ctx), debe_cambiar: !!ctx.usuario?.debe_cambiar,
  });

  r.get('/api/auth/yo', (ctx) => yo(ctx));

  r.post('/api/auth/login', async (ctx) => {
    const { usuario, clave } = await leerBody(ctx.req, 4096);
    const u = normalizarUsuario(usuario), ip = ipDe(ctx.req);
    if (!u || !clave) throw new ErrorHttp(400, 'Escriba usuario y contraseña.');
    const concluir = reservarIntento(u, ip);
    if (!concluir) {
      almacen.auditar(u, 'login_bloqueado', u, null, ip);
      ctx.res.setHeader('Retry-After', String(VENTANA_MS / 1000));
      throw new ErrorHttp(429, 'Demasiados intentos. Espere 15 minutos e intente de nuevo.');
    }
    let fila, s, valido;
    try {
      const anterior = almacen.buscar(u);
      const ok = await verificarClave(String(clave), anterior?.hash);
      fila = ok && anterior ? almacen.porId(anterior.id) : anterior;
      if (ok && fila?.activo && fila.hash === anterior.hash) s = almacen.abrirSesion(fila.id, duracionMs, ahora(), anterior.hash);
      valido = !!s;
      if (!valido) {
        const motivo = !fila ? 'no_existe' : ok && !fila.activo ? 'inactivo' : 'clave';
        almacen.auditar(u, 'login_fallido', u, { motivo }, ip);
        throw new ErrorHttp(401, 'Usuario o contraseña incorrectos.');
      }
    } finally {
      concluir(valido);
    }
    const viejo = leerCookies(ctx.req)[COOKIE];
    if (viejo) almacen.cerrarSesion(viejo);
    almacen.marcarIngreso(fila.id);
    almacen.auditar(u, 'login', u, null, ip);
    const maxAge = Math.floor(duracionMs / 1000);
    ctx.res.setHeader('Set-Cookie', [cookie(COOKIE, s.token, { maxAge }), cookie(COOKIE_CSRF, s.csrf, { httpOnly: false, maxAge })]);
    const usuarioPub = almacen.publico(almacen.porId(fila.id));
    return { ...yo({ usuario: usuarioPub, rol: fila.debe_cambiar ? 'publico' : ROL_DATOS[fila.rol] }), csrf: s.csrf, expira_en: new Date(s.expira_en).toISOString() };
  });

  r.post('/api/auth/logout', (ctx) => {
    if (ctx.token) almacen.cerrarSesion(ctx.token);
    if (ctx.usuario) almacen.auditar(quien(ctx), 'logout', quien(ctx), null, ipDe(ctx.req));
    borrarCookies(ctx.res);
    return { ok: true };
  });

  r.post('/api/auth/clave', async (ctx) => {
    if (!ctx.usuario) throw new ErrorHttp(401, 'Inicie sesión.');
    const { actual, nueva } = await leerBody(ctx.req, 4096);
    const fila = almacen.porId(ctx.usuario.id);
    if (!(await verificarClave(String(actual ?? ''), fila.hash))) throw new ErrorHttp(400, 'La contraseña actual no es correcta.');
    const error = validarClaveNueva(nueva);
    if (error) throw new ErrorHttp(400, error);
    if (nueva === actual) throw new ErrorHttp(400, 'La contraseña nueva debe ser distinta de la actual.');
    const u = await almacen.actualizar(fila.id, { clave: nueva, debeCambiar: false }, {
      hashActual: fila.hash, sesionConservada: ctx.sesion.id,
    });
    if (!u) throw new ErrorHttp(409, 'La contraseña o la sesión cambió. Inicie sesión de nuevo.');
    almacen.auditar(quien(ctx), 'clave_cambiada', quien(ctx), null, ipDe(ctx.req));
    return yo({ usuario: almacen.publico(u), rol: ROL_DATOS[u.rol] });
  });

  // ---- administración (solo admin)
  r.get('/api/usuarios', (ctx) => { soloAdmin(ctx); return almacen.listar(); });

  r.post('/api/usuarios', async (ctx) => {
    soloAdmin(ctx);
    const b = await leerBody(ctx.req, 4096);
    const usuario = normalizarUsuario(b.usuario);
    if (!RE_USUARIO.test(usuario)) throw new ErrorHttp(400, 'El usuario debe tener de 3 a 40 caracteres: letras minúsculas, números, punto, guion o guion bajo.');
    if (!ROLES_USUARIO.includes(b.rol)) throw new ErrorHttp(400, `rol debe ser uno de: ${ROLES_USUARIO.join(', ')}`);
    if (almacen.buscar(usuario)) throw new ErrorHttp(409, `Ya existe el usuario ${usuario}.`);
    const temporal = claveTemporal();
    const u = await almacen.crear({ usuario, nombre: String(b.nombre || usuario).slice(0, 120), rol: b.rol, clave: temporal, debeCambiar: true });
    almacen.auditar(quien(ctx), 'usuario_creado', usuario, { rol: b.rol }, ipDe(ctx.req));
    ctx.res.statusCode = 201;
    // La clave temporal se muestra una sola vez al admin; el usuario la cambia al entrar.
    return { usuario: almacen.publico(u), clave_temporal: temporal };
  });

  r.patch('/api/usuarios/:id', async (ctx) => {
    soloAdmin(ctx);
    const u = almacen.porId(ctx.params.id);
    if (!u) throw new ErrorHttp(404, `No existe el usuario ${ctx.params.id}`);
    const b = await leerBody(ctx.req, 4096);
    const cambios = {};
    if (b.nombre != null) { if (!String(b.nombre).trim()) throw new ErrorHttp(400, 'El nombre no puede quedar vacío.'); cambios.nombre = String(b.nombre).slice(0, 120); }
    if (b.rol != null && b.rol !== u.rol) { if (!ROLES_USUARIO.includes(b.rol)) throw new ErrorHttp(400, `rol debe ser uno de: ${ROLES_USUARIO.join(', ')}`); cambios.rol = b.rol; }
    if (b.activo != null && !!b.activo !== !!u.activo) cambios.activo = !!b.activo;
    const pierdeAdmin = u.rol === 'admin' && u.activo && (cambios.rol || cambios.activo === false);
    if (pierdeAdmin && u.id === ctx.usuario.id) throw new ErrorHttp(400, 'No puede quitarse a sí mismo el rol de admin ni desactivarse.');
    if (pierdeAdmin && almacen.adminsActivos() <= 1) throw new ErrorHttp(400, 'Debe quedar al menos un admin activo.');
    const nuevo = await almacen.actualizar(u.id, cambios);
    if (cambios.activo === false || cambios.rol) almacen.cerrarSesionesDe(u.id); // el cambio aplica de inmediato
    if (Object.keys(cambios).length) {
      const accion = cambios.activo === false ? 'usuario_desactivado' : cambios.activo === true ? 'usuario_activado' : 'usuario_editado';
      almacen.auditar(quien(ctx), accion, u.usuario, cambios.rol ? { ...cambios, rol_anterior: u.rol } : cambios, ipDe(ctx.req));
    }
    return almacen.publico(nuevo);
  });

  r.post('/api/usuarios/:id/reset', async (ctx) => {
    soloAdmin(ctx);
    const u = almacen.porId(ctx.params.id);
    if (!u) throw new ErrorHttp(404, `No existe el usuario ${ctx.params.id}`);
    const temporal = claveTemporal();
    await almacen.actualizar(u.id, { clave: temporal, debeCambiar: true }, {
      sesionConservada: u.id === ctx.usuario.id ? ctx.sesion.id : undefined,
    });
    almacen.auditar(quien(ctx), 'clave_reseteada', u.usuario, null, ipDe(ctx.req));
    return { usuario: almacen.publico(almacen.porId(u.id)), clave_temporal: temporal };
  });

  r.get('/api/auditoria', (ctx) => { soloAdmin(ctx); return almacen.auditoria(ctx.url.searchParams.get('n')); });

  const MUTA = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);
  const mismoOrigen = (req) => {
    const o = req.headers.origin;
    if (!o) return true; // clientes sin navegador (curl, pruebas): la cookie SameSite=Lax ya limita los envíos entre sitios
    try { return new URL(o).host === req.headers.host || origenes.includes(o); } catch { return false; }
  };

  /**
   * Corre antes de las rutas de datos. Responde (y devuelve true) en las rutas de auth y usuarios, en la sesión
   * vencida (401) y en mutaciones sin token CSRF o de otro origen (403).
   */
  async function manejar(req, res, url, ctx) {
    const login = url.pathname === '/api/auth/login' || url.pathname === '/api/auth/logout';
    if (ctx.vencida && !login) {
      borrarCookies(res);
      json(res, { error: 'La sesión venció o se cerró. Inicie sesión de nuevo.', sesion_vencida: true }, 401);
      return true;
    }
    if (MUTA.has(req.method)) {
      if (!mismoOrigen(req)) { json(res, { error: 'Origen no permitido.' }, 403); return true; }
      if (ctx.sesion && url.pathname !== '/api/auth/login' && req.headers['x-csrf'] !== ctx.sesion.csrf) {
        json(res, { error: 'Falta o no coincide el token CSRF (cabecera X-CSRF).' }, 403); return true;
      }
    }
    const m = r.buscar(req.method, url.pathname);
    if (!m) return false;
    if (m.metodoNoPermitido) { json(res, { error: `Método ${req.method} no permitido en ${url.pathname}` }, 405); return true; }
    const out = await m.fn({ ...ctx, req, res, url, params: m.params });
    if (out !== undefined && !res.headersSent) json(res, out, res.statusCode || 200);
    return true;
  }

  return { contexto, manejar, almacen, demo };
}
