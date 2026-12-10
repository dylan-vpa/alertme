# Seguridad y roles

Todo corre en este equipo: usuarios en SQLite (`data/auth/auth.db`, fuera de git), contraseñas con scrypt y sin proveedor externo de login.

## Roles

| Rol de usuario | Entra como | Qué puede |
|---|---|---|
| `admin` | equipo de Prevención | Todo lo de Prevención, más **Usuarios** (crear, cambiar rol, desactivar, restablecer contraseña) y la **auditoría** |
| `prevencion` | equipo de Prevención | Inmuebles con su ID, lista priorizada, plan, avisos (borrador y aprobación), base de conocimiento, flujos del agente, datos abiertos, Configuración |
| `campo` | equipo de Campo | Lo que revisa en terreno: clima por zona, fotos, visitas y protocolos internos. No ve Configuración ni usuarios |
| sin sesión | Ciudadanía (`publico`) | Cifras agregadas por barrio y zona, clima público, reportes ciudadanos. Nunca ve `INM-`, `HOG-`, coordenadas de viviendas ni teléfonos (Ley 1581) |

Los permisos de cada ruta están en un solo lugar: `server/api/permisos.js`. Las rutas nuevas usan `exigir(ctx, accion)`.

## Cómo se protege

- **Sesión:** cookie `tp_sesion` HttpOnly y SameSite=Lax, de 8 horas (`SESION_HORAS`). En la base solo se guarda el hash del token.
- **CSRF:** toda mutación con sesión exige la cabecera `X-CSRF`, y se rechaza si viene de otro origen.
- **Intentos de login:** 5 fallos por usuario o 30 por IP en 15 minutos bloquean con 429.
- **Contraseña temporal:** las cuentas nuevas y las restablecidas deben cambiar la contraseña al entrar. Hasta cambiarla, solo ven lo público.
- **Cambios de inmediato:** desactivar a alguien o cambiarle el rol cierra sus sesiones. Siempre queda al menos un admin activo, y nadie puede quitarse el rol de admin a sí mismo.
- **Auditoría:** ingresos, fallos, bloqueos y cambios de usuarios, con la IP.
- **Modo demo:** `DEMO=1` deja elegir el rol con la cabecera `X-Rol` sin login. Solo arranca con `HOST=127.0.0.1`; con `HOST=0.0.0.0` el servidor se niega.
- **Cabeceras:** en todas las respuestas van `X-Frame-Options: DENY` y `frame-ancestors 'none'` (la app no se puede incrustar en otro sitio), `nosniff` y `Referrer-Policy: same-origin`. `Permissions-Policy` solo permite micrófono, cámara y ubicación a la propia app. Con `COOKIE_SEGURA=1` (detrás de HTTPS) se agrega HSTS.
- **Archivos:** la web y el fondo del mapa no sirven nada fuera de `web/dist` y `data/basemap`.

## Primer admin

```powershell
node scripts/crear-admin.js dylan
```

Se escribe la contraseña en la terminal y no queda en ningún archivo. El mismo comando recupera el acceso si se olvida la contraseña.

Para entrar, arranque **sin** `DEMO=1` (`npm start`) y abra http://localhost:4321/app/login. Desde **Usuarios** se crean las cuentas de Prevención y Campo. La app muestra la contraseña temporal una sola vez.

## Pruebas

- `pruebas/api/auth.spec.ts`: login, CSRF, contraseña temporal, roles, desactivación y auditoría.
- `pruebas/api/contrato.spec.ts`: 403 por rol y Ley 1581, cabeceras de seguridad y rutas con `..`.
- `test/sin-nube.test.js`: nada llama a una IA en la nube.
