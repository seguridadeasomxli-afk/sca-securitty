# Respaldos y recuperación ante desastres (SEC-018, D-S26)

| Objetivo | Cómo se cumple |
|---|---|
| **RPO 1 h** | `pg_dump` cada hora (`BACKUP_INTERVAL_MINUTES=60`), alineado al reloj |
| **Cifrado** | age (X25519 + ChaCha20-Poly1305), por streaming: nada sin cifrar toca el disco. En el servidor solo hay **llaves públicas** |
| **Fuera de sitio e inmutable** | S3 (o compatible) con **Object Lock en modo COMPLIANCE**, 35 días: nadie puede borrar ni acortar la retención, ni con las credenciales del servidor ni con la cuenta raíz |
| **Prueba de restauración** | Automática cada 30 días: verifica hash y copia remota, descifra, restaura en un PostgreSQL temporal, compara tablas y filas, mide el RTO y deja un reporte |
| **Vigilancia** | Cada corrida queda en `backup_runs` (inmutable); la app alerta (correo + notificación) si no hay respaldo en 2.5 h, si falla, si no llegó a S3, si salió sin cifrar o si la prueba falló o lleva más de 35 días |
| **Mínimo privilegio** | Rol `sca_backup`: lee todo (BYPASSRLS, `pg_read_all_data`), transacciones de solo lectura por omisión, solo inserta en `backup_runs`. Contenedor sin root, solo lectura, sin capacidades |

> **Hallazgo corregido:** desde la ola 1.3 (`FORCE ROW LEVEL SECURITY`), `pg_dump` con el rol dueño
> fallaba ("query would be affected by row-level security policy"): el respaldo de producción
> anterior **no producía archivos**. El rol `sca_backup` lo resuelve sin dar privilegios de escritura.

## 1. Llaves (una sola vez, en un equipo de confianza)

Se usan **dos pares de llaves age**; cada respaldo se cifra para ambos:

| Llave | Dónde vive la privada | Para qué |
|---|---|---|
| **Maestra** | Fuera del servidor: bóveda de contraseñas del área de seguridad y copia impresa en sobre sellado (2 custodios) | Recuperación ante desastre |
| **De prueba** | En el servidor, como secreto de Docker (`BACKUP_RESTORE_IDENTITY_PATH`) | Prueba de restauración mensual automática |

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod build backup
docker run --rm --entrypoint node sca-backup:local /opt/respaldo/llaves.mjs > llave-maestra.txt
docker run --rm --entrypoint node sca-backup:local /opt/respaldo/llaves.mjs > llave-prueba.txt
grep "llave pública" llave-maestra.txt llave-prueba.txt
```

- `.env.prod`: `BACKUP_AGE_RECIPIENTS=age1…maestra,age1…prueba`
- `llave-prueba.txt` → `/etc/sca/respaldo-identidad.txt` (permisos 0640, grupo 70) y
  `BACKUP_RESTORE_IDENTITY_PATH=/etc/sca/respaldo-identidad.txt`.
- `llave-maestra.txt` → **sale del servidor** y se borra de él.

**Riesgo aceptado:** quien comprometa el servidor puede descifrar la copia remota con la llave de
prueba; ya tendría la base viva, pero la copia remota conserva 35 días (incluye datos que ARCO o la
retención ya borraron). Si no se acepta, omitir `BACKUP_RESTORE_IDENTITY_PATH` y hacer la prueba
mensual a mano con la llave maestra (sección 5); la app avisará a los 35 días sin prueba.

## 2. Bucket fuera de sitio (S3 con Object Lock)

1. Crear el bucket **con Object Lock habilitado** (solo se puede al crearlo), en otra región o
   cuenta, con cifrado del lado del servidor (SSE-S3 o SSE-KMS).
2. Usuario IAM exclusivo para el servidor, **sin permiso de borrar**:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": ["s3:PutObject", "s3:PutObjectRetention", "s3:GetObject", "s3:GetObjectRetention"],
      "Resource": "arn:aws:s3:::BUCKET/sca/*" },
    { "Effect": "Allow", "Action": ["s3:ListBucket"], "Resource": "arn:aws:s3:::BUCKET" }
  ]
}
```

3. `.env.prod`: `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_ACCESS_KEY`,
   `BACKUP_S3_SECRET_KEY` (y `BACKUP_S3_ENDPOINT` + `BACKUP_S3_FORCE_PATH_STYLE=true` para
   compatibles: Wasabi, Backblaze B2, Ceph, MinIO).
4. Regla de ciclo de vida que borre versiones vencidas (después de los 35 días de retención).

Retención resultante: local 7 días (`BACKUP_KEEP_DAYS`), remota 35 días inmutables. Si el
cliente necesita más (p. ej. auditoría anual), subir `BACKUP_S3_RETENTION_DAYS`, sabiendo que
en COMPLIANCE **no hay forma de acortarla** después.

## 3. Operación

| Acción | Comando |
|---|---|
| Estado | Administración → Auditoría → tarjeta **Respaldos**; `docker compose logs backup` |
| Respaldo inmediato | `docker compose -f docker-compose.prod.yml --env-file .env.prod exec backup node /opt/respaldo/respaldo.mjs --una-vez` |
| Prueba de restauración inmediata | `… exec backup node /opt/respaldo/respaldo.mjs --prueba` |
| Reportes de prueba (evidencia) | volumen `respaldos`, carpeta `pruebas/` (`.md` y `.json`) |

## 4. Restaurar (desastre)

1. Conseguir la **llave maestra** (custodios) y el respaldo: local (volumen `respaldos`, carpeta
   `db/`) o remoto (`aws s3 cp s3://BUCKET/sca/db/sca-AAAAMMDDTHHMMSSZ.dump.age .`).
2. Verificar el hash contra el manifiesto `….dump.age.json` (`sha256sum`).
3. Detener la app y restaurar:

```bash
bash scripts/restaurar.sh respaldos/sca-AAAAMMDDTHHMMSSZ.dump.age llave-maestra.txt
```

   Sin el script: `age -d -i llave-maestra.txt archivo.dump.age | pg_restore -d sca --clean --if-exists --no-owner --single-transaction`.
4. Evidencias: `evidencias-….tar.age` se descifra igual y se extrae en el volumen `evidencias`.
5. Arrancar la app, verificar la bitácora (Auditoría → Verificar integridad) y registrar el
   incidente.

## 5. Prueba manual (si no hay llave de prueba en el servidor)

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod run --rm \
  -v "$PWD/llave-maestra.txt:/run/secrets/respaldo_identidad:ro" backup --prueba
```

## 6. Alternativa para RPO menor a 1 h

Archivado continuo de WAL (`archive_mode=on` + `archive_command` hacia el mismo bucket, o
pgBackRest/WAL-G con cifrado) da RPO de minutos y recuperación a un punto en el tiempo. No se
activa por omisión: agrega operación (base backups, purga de WAL) que el cliente debe asumir.
