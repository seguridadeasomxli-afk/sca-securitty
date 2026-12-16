# Resumen de seguridad (Trust Center) — SCA System by Inhse Solutions

> Documento para clientes y sus áreas de ciberseguridad. Paquete detallado (políticas, modelo de
> amenazas, evaluación de impacto, cuestionario SIG/CAIQ, pentest, evidencias) disponible bajo
> acuerdo de confidencialidad: `security/docs/README.md`. ⚠️ Revisar redacción comercial con abogado.

## Arquitectura y aislamiento
- **Alojamiento en México:** Amazon Web Services, región México Central, en **dos zonas de
  disponibilidad**; borde protegido por Cloudflare (WAF administrado, OWASP, límite de intentos en
  inicio de sesión, DNSSEC). El servidor de origen solo acepta tráfico de Cloudflare con
  encabezado secreto.
- **Un entorno por cliente ("celda"):** base de datos, usuarios de base de datos, llave de
  cifrado (KMS), almacenamiento de evidencias, caché y secretos **exclusivos**. Un cliente no puede
  ver datos de otro aunque existiera un error en la aplicación.
- **Por sitio dentro del cliente:** seguridad a nivel de fila en PostgreSQL (FORCE RLS): un usuario
  solo ve los sitios asignados, también a nivel de base de datos.
- **Opción autoalojada:** el mismo sistema, endurecido, en la nube o servidores del cliente
  (incluida Microsoft Azure).

## Protección de datos
- TLS 1.2/1.3 en todo el trayecto; HSTS con precarga; encabezados de seguridad (CSP con nonce).
- Cifrado en reposo con llaves por cliente; **cifrado adicional por campo** (AES-256-GCM) de número
  de identificación, licencia federal y teléfonos, con búsqueda por índice ciego.
- Fotografías reencodificadas sin metadatos, URL firmadas por usuario y caducas, marca de agua.
- Retención automática configurable (fotos de identificación 90 días por omisión; registros
  anonimizados a los 5 años); derechos ARCO desde el sistema.
- No se recaban datos sensibles ni biométricos.

## Identidad y acceso
- Contraseñas con Argon2id y verificación contra contraseñas filtradas; **segundo factor
  obligatorio** para roles administrativos (TOTP o llaves FIDO2/passkeys).
- Sesiones del servidor revocables, cierre por inactividad, reautenticación para acciones sensibles.
- Tabletas de caseta registradas con llave criptográfica del dispositivo; revocación inmediata.
- Control de acceso por rol y por sitio; matriz de permisos verificada automáticamente.
- Acceso administrativo a la nube solo con SSO y llaves FIDO2, sin llaves de acceso permanentes.

## Integridad y auditoría
- Bitácora de auditoría **inmutable y encadenada por hash**, exportable con firma verificable.
- Registros cerrados no se editan: se enmiendan con doble control.
- Alertas de seguridad (fuerza bruta, cambios de privilegios, exportaciones masivas, cadena rota).

## Continuidad
- Base de datos Multi-AZ con recuperación a cualquier punto (RPO 5 min en plan corporativo).
- Respaldos cifrados (age) cada hora, copia **inmutable** (Object Lock modo cumplimiento, 35 días)
  en una **cuenta separada**; prueba de restauración automática mensual.
- Las casetas siguen operando **sin conexión** con cola cifrada en la tableta.
- RTO 4 h (corporativo). SLA 99.9 % / 99.5 %.

## Desarrollo seguro y cadena de suministro
- Revisión obligatoria de cambios, ramas protegidas, commits firmados.
- En cada cambio: análisis estático (CodeQL, Semgrep), dependencias (npm audit, OSV), secretos
  (gitleaks), contenedores (Trivy), escaneo dinámico (OWASP ZAP), pruebas unitarias, de
  integración, de seguridad (IDOR, RLS, autorización) y E2E.
- Imágenes mínimas (distroless), sin root, sistema de archivos de solo lectura, **firmadas**
  (Sigstore cosign) con SBOM y procedencia; producción solo ejecuta imágenes verificadas.
- Despliegue sin caída con reversión automática; aprobación humana para producción.

## Operación
- Monitoreo externo cada minuto, página de estado pública, guardia 24×7 para severidad crítica.
- Plan de respuesta a incidentes; aviso al cliente de vulneraciones en ≤ 24 h.
- Pruebas de penetración: interna guiada por OWASP WSTG en cada versión; **externa anual** [fecha
  de la primera: ●].
- Parches mensuales; vulnerabilidades críticas en ≤ 7 días.

## Cumplimiento
- Diseñado para la LFPDPPP (México); In-hse actúa como encargado del tratamiento.
- Apoya programas CTPAT/OEA (inspección de 17 puntos, sellos, trazabilidad).
- Controles mapeados a ISO/IEC 27001:2022 y OWASP ASVS (ver paquete documental).
  [No se declara certificación hasta obtenerla.]

Contacto de seguridad: seguridad@[dominio] · `/.well-known/security.txt`.
