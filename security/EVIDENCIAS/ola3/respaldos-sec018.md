# Prueba de restauración de respaldo (SEC-018)

- Fecha: 2026-12-16T06:02:10.453Z
- Respaldo: `sca-20261216T060209Z.dump.age` (creado 2026-12-16T06:02:09.279Z)
- Tiempo de restauración (RTO medido): 1.7 s · total 2.6 s
- Tablas: 61 · filas: 292943

| Control | Resultado | Detalle |
|---|---|---|
| Integridad: SHA-256 igual al del manifiesto | OK | d431e2d49873e435 |
| Respaldo cifrado (age) | OK | sí |
| Antigüedad del respaldo dentro del RPO (≤ 2 intervalos) | OK | 0 min |
| Copia fuera de sitio existe con el mismo tamaño | OK | sca/db/sca-20261216T060209Z.dump.age |
| Copia fuera de sitio bajo retención (Object Lock) | OK | COMPLIANCE hasta 2027-01-20T06:02:10.000Z |
| Descifrado y pg_restore sin errores | OK | 1.7 s |
| Todas las tablas del manifiesto existen | OK | 61 tablas |
| Filas restauradas ≥ 99 % de las contadas al respaldar | OK | 292943 de 292943 |
| Bitácora de auditoría completa | OK | 1 ≥ 1 |

Sin diferencias de conteo.

**Resultado: restauración verificada.**

## Pruebas de ataque (manuales, 2026-12-16)

| Ataque | Resultado esperado | Resultado |
|---|---|---|
| Alterar 1 byte del respaldo cifrado | Hash distinto y age rechaza (etiqueta inválida) | OK: "invalid tag", prueba FALLA |
| Restaurar con otra llave age | Rechazo | OK: "no identity matched any of the file's recipients" |
| Borrar la copia en S3 (credencial del servidor) | Rechazo por Object Lock COMPLIANCE | OK: AccessDenied |
| Acortar la retención en S3 | Rechazo | OK: AccessDenied |
| Arrancar en producción sin llave pública | El servicio no arranca | OK: backup.fatal |
| pg_dump con el rol dueño (FORCE RLS) | Antes fallaba en silencio; ahora rol sca_backup con BYPASSRLS | OK: 61 tablas, 292 940 filas |
| Escribir con sca_backup | Rechazo | OK: read-only / permission denied |

Entorno: base de demo local, S3 emulado (LocalStack) con Object Lock.
