# Plan de respuesta a incidentes de seguridad

Versión 1.0 · 2026-12-16 · Basado en NIST SP 800-61r2. Prueba: simulacro semestral de mesa.

## 1. Roles
| Rol | Responsabilidad |
|---|---|
| Responsable de seguridad (líder del incidente) | clasifica, coordina, decide contención y comunicación |
| Administrador del sistema | ejecuta contención técnica, conserva evidencia, restaura |
| Supervisor de sitio | contención física (casetas, tabletas), reporte en sitio |
| Oficial de privacidad / jurídico | evalúa vulneración de datos personales y avisos a titulares |
| Dirección | aprueba comunicación externa y recursos |

Mantener fuera del sistema una lista de contactos con teléfono (no depender de SCA para avisar).

## 2. Clasificación
| Severidad | Ejemplos | Tiempo de respuesta |
|---|---|---|
| **Crítica** | filtración de datos personales, compromiso de cuenta SUPERADMIN, ransomware, `AUDIT_CHAIN_BROKEN` | inmediata (≤ 1 h) |
| **Alta** | compromiso de cuenta de supervisor, tableta robada sin revocar, `MALWARE`, `BACKUP_FAILED` repetido | ≤ 4 h |
| **Media** | `BRUTE_FORCE`, `CROSS_SITE_DENIED`, `MASS_EXPORT`, `FORGED_CODE`, `TRAFFIC_SPIKE` | ≤ 1 día hábil |
| **Baja** | intentos aislados, falsos positivos | revisión semanal |

## 3. Detección (fuentes)
- Alertas de seguridad (Administración → Auditoría) y correo a los destinatarios configurados.
- Bitácora JSON del contenedor `app` (`docker compose logs app`), correlación por `requestId`.
- Verificación horaria de la cadena de auditoría; exportación firmada para análisis externo
  (`node scripts/verificar-bitacora.mjs <archivo.json>`).
- Reportes externos vía `/.well-known/security.txt` y `/divulgacion`.
- Monitor de respaldos (`backup_runs`).

## 4. Guías por escenario

### 4.1 Cuenta comprometida
1. Administración → Usuarios → cerrar todas las sesiones del usuario y dar de baja o cambiar
   contraseña (revoca sesiones en el acto).
2. Revisar en Auditoría las acciones del usuario desde el último acceso legítimo (filtrar por usuario);
   revisar exportaciones y vistas de identificaciones.
3. Si era privilegiada: revisar cambios de rol (`PRIVILEGE_CHANGE`) y revertirlos.
4. Reinscribir el segundo factor en persona.

### 4.2 Tableta perdida o robada
1. Supervisor: Administración → Tabletas → revocar (cierra sesiones, alerta `DEVICE_REVOKED`).
2. La cola sin conexión de esa tableta queda ilegible (llave derivada en servidor y borrada al salir).
3. Registrar una nueva tableta; revisar registros sincronizados tarde (`OFFLINE_SYNC_REVIEW`).

### 4.3 Filtración o sospecha de filtración de datos personales
1. Contener: identificar el canal (exportación, cuenta, respaldo, servidor) y cerrarlo.
2. Determinar titulares y datos afectados con la bitácora (vistas y exportaciones).
3. Oficial de privacidad: si afecta significativamente derechos patrimoniales o morales,
   **informar a los titulares sin dilación** (art. 20 LFPDPPP; art. 64 del reglamento: naturaleza
   del incidente, datos comprometidos, recomendaciones, acciones correctivas, medios de contacto).
4. Documentar el análisis de causa y medidas (art. 65 del reglamento).

### 4.4 Alteración de la bitácora (`AUDIT_CHAIN_BROKEN`)
1. No reiniciar ni restaurar todavía: exportar la bitácora firmada y copiar los registros del
   contenedor `postgres` (evidencia).
2. Identificar el primer eslabón roto (la alerta indica el id); revisar accesos con el rol dueño
   o superusuario (solo ellos pueden desactivar triggers, y eso deja rastro de DDL).
3. Rotar contraseñas de BD; restaurar desde un respaldo previo verificado si hubo manipulación de datos.

### 4.5 Ransomware o servidor comprometido
1. Aislar el servidor de la red; no pagar rescate.
2. Activar el DRP (`DRP.md`) en infraestructura limpia con el respaldo inmutable de S3.
3. Rotar **todos** los secretos (`ARQUITECTURA.md` §5) y revocar tabletas y sesiones.

### 4.6 Secreto publicado en el repositorio
Procedimiento de `security/PROTECCION_RAMAS.md` §6 (rotar primero, después limpiar).

### 4.7 Vulnerabilidad reportada externamente
Acusar recibo en 3 días hábiles; tratar según `GESTION_VULNERABILIDADES.md`.

## 5. Conservación de evidencia
- Exportación firmada de la bitácora, `docker compose logs --timestamps` de todos los servicios,
  `backup_runs`, copia del volumen afectado (solo lectura) y hash SHA-256 de cada archivo.
- Cadena de custodia: quién tomó qué, cuándo y dónde se guarda.

## 6. Cierre y lecciones aprendidas
Dentro de 10 días hábiles: informe con línea de tiempo, causa raíz, impacto, acciones correctivas
(con hallazgo `SEC-xxx` en `security/REPORTE_HALLAZGOS.md` y prueba de regresión) y cambios a este plan.
