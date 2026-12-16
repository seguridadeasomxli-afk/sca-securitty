# Anexo B — Acuerdo de niveles de servicio (SLA)

> ⚠️ BORRADOR PARA REVISIÓN DE ABOGADO. Valores sugeridos; ajustar por cliente en el Anexo A.

## 1. Disponibilidad comprometida

| Plan | Disponibilidad mensual | Tiempo máximo de caída al mes (aprox.) | Arquitectura |
|---|---|---|---|
| **Estándar** | **99.5 %** | 3 h 39 min | Opción económica (un servidor por cliente) |
| **Corporativo** | **99.9 %** | 43 min | Opción principal (contenedores en dos zonas, base de datos Multi-AZ) |
| Autoalojado en el cliente | Sin compromiso de disponibilidad de infraestructura; aplica solo el soporte | — | Infraestructura del cliente |

**Medición:** monitoreo externo cada minuto desde varias ubicaciones a la página de salud del
cliente. Un minuto cuenta como caído si fallan al menos dos ubicaciones. Fórmula:
`disponibilidad = (minutos del mes − minutos caídos excluidos) / minutos del mes`.

**Exclusiones:** mantenimiento programado avisado con 5 días hábiles (máx. 4 h/mes, de 22:00 a
06:00 hora del centro); fallas del internet o equipo del cliente; caso fortuito; suspensión por
falta de pago o uso indebido; funciones beta. Nota: las casetas siguen registrando personas sin
conexión y sincronizan después.

## 2. Severidades y tiempos de atención

| Severidad | Definición | Ejemplo | Primera respuesta | Solución o alternativa | Horario |
|---|---|---|---|---|---|
| **S1 Crítica** | Servicio caído o inutilizable para todo un cliente; incidente de seguridad confirmado | No se puede iniciar sesión en ningún sitio | **30 min** | **4 h** | 24×7 |
| **S2 Alta** | Función crítica degradada sin alternativa | Monitor en vivo no actualiza; un sitio sin acceso | **2 h** | **8 h** | 24×7 |
| **S3 Media** | Falla con alternativa | Un reporte no se genera | 8 h hábiles | 5 días hábiles | Lun–Vie 9–18 |
| **S4 Baja** | Consulta, cambio menor, mejora | Ajuste de catálogo | 2 días hábiles | Según plan | Lun–Vie 9–18 |

Canales: S1/S2 teléfono de guardia [●] **y** correo soporte@[dominio]; S3/S4 correo o portal.

## 3. Objetivos de recuperación
- **RPO** (pérdida máxima de datos): 5 minutos (plan corporativo, recuperación a un punto en el
  tiempo); 1 hora (plan estándar, respaldo cada hora).
- **RTO** (tiempo de restablecimiento ante desastre): 4 horas corporativo; 8 horas estándar.
- Respaldos cifrados e inmutables durante 35 días, en cuenta separada; prueba de restauración mensual.

## 4. Créditos por incumplimiento

| Disponibilidad real (plan 99.9 %) | Disponibilidad real (plan 99.5 %) | Crédito sobre la cuota mensual |
|---|---|---|
| < 99.9 % y ≥ 99.5 % | < 99.5 % y ≥ 99.0 % | 10 % |
| < 99.5 % y ≥ 99.0 % | < 99.0 % y ≥ 98.0 % | 25 % |
| < 99.0 % | < 98.0 % | 50 % |

- Se solicitan por escrito dentro de los 30 días siguientes al mes afectado; se aplican en la
  siguiente factura (nota de crédito CFDI). Tope: 50 % de la cuota mensual.
- Tres meses consecutivos bajo el 99.0 % permiten a EL CLIENTE terminar sin penalización.

## 5. Informes
Mensual: disponibilidad, incidentes S1/S2 con causa raíz, cambios desplegados, resultado de la
prueba de restauración. Página de estado pública: status.[dominio].
