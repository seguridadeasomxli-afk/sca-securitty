# 01 · Despliegue y reversión

**Quién:** integrador (despliegue) + segundo administrador (aprobación). **Duración:** 15–30 min por ambiente.

## Antes
1. El cambio está en `main` con PR revisado y `seguridad` en verde.
2. **Migraciones compatibles hacia atrás** (expandir → migrar → contraer): una versión nunca borra o
   renombra columnas que la versión anterior usa. Borrar va en una versión posterior. Así la
   reversión a la imagen anterior siempre funciona sin tocar la base.
3. Aviso al cliente 48 h antes si hay cambios visibles; ventana: mar/jue 22:00–23:00 (centro).

## Opción principal (AWS) — automático
1. **[AUTOMATIZADO]** Merge a `main` → `seguridad.yml` publica y firma imágenes → `deploy.yml`:
   verifica firma Cosign, copia el digest a ECR de staging, por cada cliente: **respaldo verificado
   → migración (tarea aparte con el rol dueño) → actualización gradual** (las tareas nuevas deben
   pasar `/api/health` antes de retirar las viejas) → `scripts/healthcheck.sh`.
2. **[ACCIÓN HUMANA]** GitHub → *Actions → despliegue* → revisa staging → *Review deployments →
   produccion → Approve*. Mismo proceso en producción.
3. **[VERIFICACIÓN]** El job termina en verde; `status.<dominio>` sin incidentes; en la app, un
   supervisor abre el monitor en vivo y ve eventos.

Manual (sin pipeline, con sesión AWS del ambiente):
```bash
bash infra/scripts/desplegar.sh produccion --app <ecr>/sca-app@sha256:… --respaldo <ecr>/sca-backup@sha256:… [--cliente piloto]
```

## Reversión (un comando)
- **Automática:** si las tareas nuevas no quedan sanas, el *circuit breaker* de ECS regresa solo a la
  revisión anterior y el job falla.
- **Manual (problema funcional detectado después):** GitHub → *Actions → despliegue → Run workflow*
  → `sha` = el desplegado, `entorno` = produccion, `reversion` = ✔. O en terminal:
  ```bash
  bash infra/scripts/desplegar.sh produccion --reversion [--cliente piloto]
  ```
  Usa la imagen guardada en `/sca/produccion/<cliente>/imagen-anterior` (SSM). No corre migraciones.
- Si la migración dañó datos: `02_restauracion.md` (PITR al minuto anterior al despliegue).

## Opción económica / servidor del cliente
```bash
cd infra/ansible
# actualiza sca_imagen_app / sca_imagen_respaldo en el inventario con los digests nuevos
ansible-playbook -i inventario/<cliente>.local.yml site.yml --tags sca --ask-vault-pass
```
El rol hace respaldo previo, descarga las imágenes firmadas y levanta con `--wait` (migra al
arrancar). Reversión: vuelve a poner los digests anteriores en el inventario y repite el comando.
Hay un corte de ~30–60 s (un solo servidor): hazlo en la ventana.
