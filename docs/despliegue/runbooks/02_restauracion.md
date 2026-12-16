# 02 · Restauración de base de datos o de un archivo de evidencia

**Quién:** integrador + aprobación de dirección (producción). **Objetivos:** RPO ≤ 1 h, RTO ≤ 4 h.
Prueba completa en staging **cada mes** (`10_mantenimiento_mensual.md`) y antes del go-live.

## A. Opción principal — PITR de RDS (error humano, migración mala)
1. **[ACCIÓN HUMANA]** Define el minuto exacto anterior al problema (bitácora de auditoría,
   hora del despliegue). Detén escrituras si el daño sigue: escala el servicio de la app a 0
   (`aws ecs update-service --desired-count 0`) y avisa al cliente.
2. **[ACCIÓN HUMANA]** Consola RDS → instancia `sca-prod` → *Actions → Restore to point in time* →
   *Custom date and time* → nombre `sca-prod-restaurada-<fecha>`, misma clase, Multi-AZ, mismo grupo
   de subredes, grupo de seguridad `sca-prod-rds`, grupo de parámetros `sca-prod-pg16`, misma llave KMS.
3. Opciones: (a) cambiar `DATABASE_URL`/`MIGRATE_DATABASE_URL` de la celda al nuevo endpoint
   (`rotate-secrets.sh` o Secrets Manager) y forzar despliegue; o (b) extraer solo las tablas
   afectadas con `pg_dump -t` desde la instancia restaurada e importarlas.
4. **[VERIFICACIÓN]** Conteos de `access_records`, `audit_logs` y verificación de la cadena de
   auditoría (Administración → Auditoría → Verificar cadena) correctos; monitor en vivo funciona.
5. Elimina la instancia temporal cuando todo esté verificado (o renómbrala y actualiza Terraform).

## B. Desde el respaldo cifrado inmutable (desastre, ransomware, pérdida de la cuenta)
1. **[ACCIÓN HUMANA]** Dos custodios abren el sobre de la **llave maestra** age.
2. Descarga el respaldo desde la cuenta de respaldos (no requiere la cuenta de producción):
   `aws s3 cp s3://sca-respaldos-<id>/sca/produccion/<cliente>/db/<archivo>.dump.age .`
3. Descifra y restaura en una base vacía (con los roles creados por `infra/scripts/alta-cliente.sh`):
   ```bash
   docker run --rm -i -v "$PWD:/w" --entrypoint node <ecr>/sca-backup@sha256:… /opt/respaldo/descifrar.mjs /w/<archivo>.dump.age /w/llave-maestra.txt > dump.custom
   pg_restore --no-owner --role=sca_<cliente>_owner --single-transaction -d "postgresql://…/sca_<cliente>" dump.custom
   ```
   (en compose: `bash scripts/restaurar.sh <archivo.dump.age> <llave>`; ver `security/RESPALDOS.md`).
4. **[VERIFICACIÓN]** Igual que A.4. Registra el RTO real.
5. Destruye `dump.custom` y la copia de la llave maestra (vuelve a sellarla).

## C. Un solo archivo de evidencia
- **AWS:** S3 → bucket `sca-prod-<cliente>-evidencias-…` → activa *Show versions* → busca la clave
  (columna `objectKey` de la tabla `evidences`; verifica después que el `sha256` coincide) → selecciona la
  versión anterior/borrada → *Restore* (o elimina el *delete marker*). Disponible 30 días.
- **Compose:** las evidencias van en el respaldo diario `evidencias-*.tar.age` del contenedor
  `backup`; descifra y extrae solo ese archivo al volumen `evidencias`.
- **[VERIFICACIÓN]** Abre el registro en la app y comprueba que la foto se ve (la URL firmada se genera al abrir).

## D. Prueba automática mensual
El contenedor de respaldo restaura cada 30 días en un PostgreSQL temporal y deja el resultado en
`backup_runs`; la app alerta si falla o si pasan 35 días sin prueba. Esto **no sustituye** la
prueba manual completa en staging (A o B) antes del go-live y cada trimestre.
