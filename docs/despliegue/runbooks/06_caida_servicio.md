# 06 · Caída o degradación del servicio

**Quién:** guardia del integrador. **Severidad** según `docs/legal/SLA.md`: S1 caída total de un
cliente (respuesta ≤ 30 min, 24×7); S2 función crítica degradada (≤ 2 h).

## Matriz de escalamiento (llenar)

| Nivel | Quién | Teléfono | Cuándo |
|---|---|---|---|
| 1 | Guardia del integrador | __________ | Alerta inmediata (Better Stack / CloudWatch) |
| 2 | Responsable técnico del integrador | __________ | S1 sin diagnóstico en 15 min |
| 3 | Dirección In-hse Solutions | __________ | S1 > 30 min o afecta a varios clientes |
| Cliente | Contacto de seguridad del cliente | __________ | Toda S1/S2: aviso al confirmar |
| AWS | Soporte (plan Business recomendado) | Consola → Support | Falla de servicio de AWS |
| Cloudflare | Soporte | Panel → Support | Falla del borde |

## Diagnóstico rápido (primeros 10 minutos)
1. **¿Es uno o todos?** `status.<dominio>` y Better Stack: ¿un cliente o todos? ¿todas las regiones de prueba?
2. **Borde:** cloudflarestatus.com; panel de Cloudflare → *Analytics → Security*: ¿el WAF está
   bloqueando tráfico legítimo (falso positivo)? → crea excepción temporal y documenta.
3. **AWS:** health.aws.amazon.com (región México Central) y *AWS Health Dashboard* de la cuenta.
4. **Aplicación (AWS):** ECS → clúster → servicio del cliente: ¿tareas sanas? *Events* (falla de
   health check, sin memoria, no puede leer secretos). CloudWatch Logs: busca `level":"error"`.
5. **Base de datos:** RDS → *Monitoring*: CPU, conexiones, almacenamiento libre, *Events* (failover).
6. **Despliegue reciente:** ¿hubo despliegue en la última hora? → **revertir primero, investigar
   después** (`01_despliegue_y_reversion.md`).
7. **Servidor único (económica/cliente):** `docker compose -f docker-compose.prod.yml ps` y
   `docker compose … logs --tail 200 app proxy`; disco lleno (`df -h`), memoria (`free -m`).

## Acciones comunes
| Síntoma | Acción |
|---|---|
| Tareas reinician por memoria | Subir `memoria` de la celda (Terraform) o `tareas_max`; revisar fuga en logs |
| RDS al 100 % CPU | Performance/consultas lentas en logs (`log_min_duration_statement`); escalar clase (corte de 1–2 min en Multi-AZ) |
| Almacenamiento RDS lleno | Autoescalado hasta `rds_gb_max`; si llegó al tope, subirlo |
| Certificado | `healthcheck.sh` indica días; ACM/Cloudflare renuevan solos: revisa validación DNS |
| Correo no llega | SES → *Reputation*, rebotes; verificar sandbox y DKIM |
| Casetas sin internet | Las tabletas siguen registrando personas sin conexión; revisar LTE del sitio |

## Comunicación
- Al confirmar S1/S2: incidente en la página de estado ("Investigando") y correo al contacto del
  cliente. Actualizar cada 30 min. Al cerrar: "Resuelto" con hora de inicio y fin.
- En 5 días hábiles: **informe posincidente** (causa raíz, línea de tiempo, acciones) y cálculo de
  disponibilidad del mes para créditos del SLA.
