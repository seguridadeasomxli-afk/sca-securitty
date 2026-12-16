# Runbooks de operación

Procedimientos paso a paso para el integrador de guardia. Cada uno indica quién lo ejecuta,
cuánto tarda y cómo verificar. Si un paso falla, **detente y escala** (matriz en `06_caida_servicio.md`).

| # | Runbook | Cuándo |
|---|---|---|
| 01 | [Despliegue y reversión](01_despliegue_y_reversion.md) | Cada versión; reversión ante falla |
| 02 | [Restauración de BD o de una evidencia](02_restauracion.md) | Pérdida de datos, prueba mensual, DRP |
| 03 | [Rotación de secretos](03_rotacion_secretos.md) | Calendario, salida de personal, sospecha de fuga |
| 04 | [Tableta robada o extraviada](04_tableta_robada.md) | Aviso del supervisor |
| 05 | [Alta de un cliente nuevo](05_alta_cliente.md) | Firma de contrato |
| 06 | [Caída del servicio](06_caida_servicio.md) | Alerta de monitoreo o reporte de cliente |
| 07 | [Incidente de seguridad](07_incidente_seguridad.md) | Alerta GuardDuty/app, reporte externo |
| 08 | [Brecha de datos personales](08_brecha_datos_personales.md) | Confirmación de acceso indebido a datos |
| 09 | [Calendario de renovaciones](09_calendario_renovaciones.md) | Revisión mensual |
| 10 | [Mantenimiento mensual](10_mantenimiento_mensual.md) | Primer martes de cada mes |

Plan general de respuesta a incidentes y DRP de la aplicación: `security/docs/RESPUESTA_INCIDENTES.md`
y `security/docs/DRP.md`.
