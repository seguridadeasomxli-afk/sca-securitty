# Plan de recuperación ante desastres (DRP)

Versión 1.0 · 2026-12-16 · Detalle operativo de respaldos: `security/RESPALDOS.md` (SEC-018, D-S26).

## 1. Objetivos
| Métrica | Objetivo | Evidencia |
|---|---|---|
| RPO | 1 hora (respaldo horario) | `backup_runs`, monitor de respaldos |
| RTO (BD) | 4 horas incluyendo nuevo servidor; restauración de la BD medida: segundos con el volumen demo | `security/EVIDENCIAS/ola3/respaldos-sec018.md` |
| Continuidad en caseta | operación sin conexión de personas mientras la app está caída | PWA (D-048), `sin-conexion.spec.ts` |

## 2. Escenarios
| Escenario | Respuesta |
|---|---|
| Caída de la app o Redis | `docker compose -f docker-compose.prod.yml --env-file .env.prod up -d`; casetas siguen sin conexión |
| Corrupción o borrado de datos | restaurar el último respaldo íntegro anterior al evento (§3) |
| Pérdida total del servidor | nuevo servidor + imágenes firmadas por digest + respaldo de S3 (§3–4) |
| Ransomware | igual que pérdida total, en red limpia; el respaldo de S3 no se puede borrar (Object Lock COMPLIANCE) |
| Pérdida de llaves | la llave maestra age tiene dos custodios; sin ella los respaldos no se recuperan |

## 3. Procedimiento de recuperación total
1. **Declarar el desastre** (líder del incidente) y registrar la hora.
2. **Infraestructura:** servidor Linux con Docker; clonar el repositorio en la versión desplegada;
   crear `.env.prod` con secretos nuevos **excepto `ENCRYPTION_KEY`**, que debe ser la original:
   de ella derivan las llaves de campos cifrados, índices ciegos, PIN, códigos de recuperación,
   QR y gafetes firmados (`src/lib/keys.ts`). Se guarda en la bóveda de la empresa junto a la
   llave maestra age. `AUTH_SECRET` puede ser nueva (solo invalida sesiones y enlaces vigentes).
3. **Imágenes:** verificar la firma y desplegar por digest (`security/PROTECCION_RAMAS.md` §5).
4. **Base de datos:** levantar `postgres`, aplicar roles y restaurar:
   `bash scripts/restaurar.sh <archivo.dump.age> <llave-maestra.txt>` (verifica hash del manifiesto).
5. **Evidencias:** descifrar `evidencias-….tar.age` y extraer en el volumen `evidencias`.
6. **Arranque:** `app`, `proxy`, `backup`; `bash scripts/verificar-contenedores.sh`.
7. **Verificación:** iniciar sesión, Auditoría → Verificar integridad, revisar el último registro
   y que las tabletas sincronicen su cola.
8. **Cierre:** registrar RPO/RTO reales y lecciones aprendidas.

## 4. Pruebas
- Automática mensual: el contenedor `backup` restaura en un PostgreSQL temporal, compara tablas
  y filas, mide el RTO y alerta si falla o lleva más de 35 días sin correr.
- Simulacro anual completo (servidor nuevo) con un custodio de la llave; registrar resultado en
  `security/EVIDENCIAS/`.

## 5. Dependencias externas
DNS del dominio, proveedor de S3, SMTP, Let's Encrypt (Caddy). Documentar cuentas y contactos
fuera de SCA.
