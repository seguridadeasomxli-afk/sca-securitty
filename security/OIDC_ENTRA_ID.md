# Inicio de sesión corporativo con Microsoft Entra ID (OIDC) — guía de integración

Estado: **documentado, no activado** (SEC-011, D-S23). Depende del inquilino de Entra ID del
cliente; se activa por configuración sin cambiar el modelo de permisos del SCA.

## 1. Registro de la aplicación en Entra ID
1. Entra ID → Registros de aplicaciones → Nuevo registro, «SCA Control de Accesos», cuentas
   solo de este directorio (un inquilino).
2. URI de redirección (web): `https://<dominio-sca>/api/auth/callback/microsoft-entra-id`.
3. Certificados y secretos → secreto de cliente (vigencia máx. 12 meses, con recordatorio de
   rotación) o, preferible, certificado.
4. Configuración de token → reclamación opcional `groups` (tipo «grupos de seguridad», como
   IDs de objeto) y `amr`.
5. Acceso condicional: exigir MFA y dispositivo conforme para la app SCA.

## 2. Configuración en el SCA
Variables (validar en `src/lib/config-check.ts` al activarlo):
```
AUTH_MICROSOFT_ENTRA_ID_ID=<client id>
AUTH_MICROSOFT_ENTRA_ID_SECRET=<secreto>
AUTH_MICROSOFT_ENTRA_ID_ISSUER=https://login.microsoftonline.com/<tenant-id>/v2.0
SCA_ENTRA_GROUP_ROLES='{"<objectId grupo>":"SUPERVISOR", "<objectId>":"SECURITY_MANAGER"}'
```
Proveedor de Auth.js v5: `MicrosoftEntraID` de `next-auth/providers/microsoft-entra-id`,
agregado en `src/lib/auth/config.ts` junto a credenciales.

## 3. Reglas obligatorias de la integración
- **Sin alta automática (no JIT):** solo entra quien ya existe en `users` con el mismo correo
  verificado o con `oid` vinculado (`externalId`). Un usuario desconocido recibe el mensaje
  genérico y se audita el intento.
- **Mapeo de grupos → rol:** el rol se recalcula en cada inicio desde `SCA_ENTRA_GROUP_ROLES`;
  si cambia, `revokeUserSessions()` y alerta de cambio de privilegio. Sin grupo mapeado → sin
  acceso. El rol SUPER_ADMIN **nunca** se otorga por grupo.
- **Alcance de sitios:** se mantiene en el SCA (`user_sites`); Entra ID no lo define.
- **MFA:** exigir `amr` con `mfa` (o acceso condicional) en el token; si falta, se rechaza.
  La sesión del SCA sigue siendo de servidor (`user_sessions`) con la misma inactividad y
  reautenticación (D-S14, D-S19); la reautenticación pide de nuevo a Entra ID con
  `prompt=login` y `max_age=0`.
- **Oficiales de caseta:** siguen requiriendo tableta registrada (D-S15); OIDC no la sustituye.
- **Cuentas locales de emergencia (break-glass):** 2 administradores locales con contraseña
  larga y passkey, guardadas en sobre sellado; su uso genera alerta y se revisa cada uso.
- **Baja:** deshabilitar en Entra ID no cierra sesiones activas del SCA; el proceso de baja
  debe desactivar también al usuario en el SCA (o sincronizar con un job que consulte Graph).

## 4. Pruebas al activarlo
Usuario sin grupo → denegado; usuario desconocido → denegado sin alta; token sin `mfa` →
denegado; cambio de grupo → sesiones revocadas; break-glass → alerta generada.
