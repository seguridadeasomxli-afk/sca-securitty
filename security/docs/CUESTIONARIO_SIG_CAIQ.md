# Cuestionario de seguridad de proveedor (CSA CAIQ v4 / SIG Lite)

Versión 1.0 · 2026-12-16 · Respuestas para SCA como aplicación autohospedada por el cliente.
«Cliente» = empresa operadora que hospeda SCA. Respuestas: **Sí** (control implementado y
probado), **Parcial**, **Cliente** (responsabilidad de quien hospeda), **N/A**.
Cada «Sí» remite a evidencia verificable en el repositorio.

| CAIQ | SIG Lite | Pregunta | Respuesta | Evidencia |
|---|---|---|---|---|
| A&A-01 | A. Riesgo | ¿Hay evaluaciones de seguridad independientes o internas periódicas? | Parcial: pentest interno WSTG automatizado y matriz de autorización en cada CI; pentest externo anual por contratar | `PENTEST.md`, `security/EVIDENCIAS/ola4/` |
| AIS-01 | I. Desarrollo | ¿Se sigue un ciclo de desarrollo seguro con estándares (OWASP ASVS/WSTG)? | Sí | `CLAUDE.md` (reglas obligatorias), `security/00_LINEA_BASE.md`, `.github/pull_request_template.md` |
| AIS-05 | I. Desarrollo | ¿Pruebas de seguridad automatizadas antes de liberar? | Sí: SAST (Semgrep, CodeQL), secretos, dependencias, contenedores, DAST (ZAP), pruebas de ataque | `.github/workflows/`, `tests/security/`, `tests/e2e/` |
| AIS-07 | I. Desarrollo | ¿Se corrigen vulnerabilidades de la aplicación con plazos definidos? | Sí | `GESTION_VULNERABILIDADES.md`, `security/REPORTE_HALLAZGOS.md` |
| BCR-08 | K. Continuidad | ¿Respaldos cifrados, fuera de sitio y probados? | Sí: horario, age, S3 Object Lock 35 días, restauración automática mensual | `security/RESPALDOS.md`, `tests/security/backups.test.ts` |
| BCR-09/10 | K. Continuidad | ¿Plan de recuperación con RPO/RTO probado? | Sí (RPO 1 h; RTO objetivo 4 h); simulacro anual a cargo del cliente | `DRP.md` |
| CCC-01..03 | G. Operaciones | ¿Gestión de cambios con revisión y aprobación? | Sí: PR obligatorio, CODEOWNERS, checks requeridos | `security/PROTECCION_RAMAS.md` |
| CCC-06 | G. Operaciones | ¿Configuraciones base endurecidas? | Sí | `GUIA_HARDENING.md`, `scripts/verificar-contenedores.sh` |
| CEK-01..03 | D. Activos / Cripto | ¿Política de cifrado y gestión de llaves? | Sí | `POLITICAS.md` §4, `src/lib/keys.ts` |
| CEK-03 | D | ¿Datos sensibles cifrados en reposo? | Sí: campos personales AES-256-GCM por sobre; respaldos age; disco cifrado = Cliente | `src/lib/security/field-crypto.ts`, `tests/security/field-encryption.test.ts` |
| CEK-04 | D | ¿Cifrado en tránsito? | Sí: TLS 1.2+ en Caddy, HSTS preload | `deploy/Caddyfile`, `next.config.ts` |
| DSP-01 | P. Privacidad | ¿Inventario y clasificación de datos? | Sí, generado del código | `security/docs/generados/INVENTARIO_DATOS.md`, `POLITICAS.md` §3 |
| DSP-07 | P | ¿Privacidad por diseño / PIA? | Sí | `PIA.md`, `MODELO_AMENAZAS.md` §3 |
| DSP-16 | P | ¿Retención y eliminación de datos? | Sí, automática y configurable | `src/lib/privacy/retention.ts`, `PIA.md` §3 |
| DSP-11 | P | ¿Atención de derechos de titulares (ARCO)? | Sí | Administración → Privacidad, `tests/integration/privacy.test.ts` |
| GRC-01..05 | A. Riesgo | ¿Políticas aprobadas y revisadas? | Parcial: redactadas; aprobación formal = Cliente | `POLITICAS.md` |
| HRS-* | E. RR. HH. | Antecedentes, capacitación y baja de personal | Cliente | `POLITICAS.md` §1, §12 |
| IAM-02 | H. Accesos | ¿Mínimo privilegio y matriz de roles? | Sí, generada del código y vigilada en CI | `security/docs/generados/PERMISOS.md`, `tests/unit/authz-coverage.test.ts` |
| IAM-08 | H | ¿Revisión periódica de accesos? | Parcial: herramienta en Administración → Usuarios; ejecución trimestral = Cliente | `POLITICAS.md` §1 |
| IAM-10 | H | ¿Segregación de funciones? | Sí: enmiendas con doble control; liberación de sellos con permiso propio | `src/lib/access/amendments.ts`, `tests/security/idor.test.ts` |
| IAM-14 | H | ¿MFA para accesos privilegiados? | Sí, obligatorio por rol (en código) | `src/lib/auth/mfa-policy.ts`, `tests/security/mfa.test.ts` |
| IAM-16 | H | ¿Aislamiento entre clientes/sitios? | Sí: filtro de aplicación + RLS `FORCE` | `tests/security/db-integrity.test.ts`, `tests/e2e/matriz-autorizacion.spec.ts` |
| IPY-* | — | Portabilidad | Sí: exportaciones Excel/PDF, respaldo `pg_dump` estándar | `docs/MANUAL_ADMIN.md` |
| IVS-03 | N. Red | ¿Segmentación de red? | Sí: red `data` interna; solo el proxy expuesto | `docker-compose.prod.yml`, `ARQUITECTURA.md` |
| IVS-04 | N | ¿Endurecimiento de SO y contenedores? | Sí (contenedores); SO = Cliente | `GUIA_HARDENING.md` |
| LOG-01..05 | J. Monitoreo | ¿Bitácoras de auditoría protegidas contra alteración? | Sí: encadenada, inmutable, verificada cada hora, exportación firmada | `tests/security/db-integrity.test.ts`, `scripts/verificar-bitacora.mjs` |
| LOG-13 | J | ¿Alertas de seguridad? | Sí: 13 tipos de alerta | `src/lib/security/alerts.ts`, `POLITICAS.md` §5 |
| SEF-01..05 | J. Incidentes | ¿Plan de respuesta a incidentes y notificación? | Sí | `RESPUESTA_INCIDENTES.md` |
| STA-* | C. Terceros | ¿Gestión de proveedores y cadena de suministro? | Sí (software): SBOM, firma, dependencias fijadas; contratos = Cliente | `security/sbom/`, `.github/dependabot.yml` |
| TVM-01..10 | I/G | ¿Gestión de vulnerabilidades y parches? | Sí | `GESTION_VULNERABILIDADES.md` |
| UEM-* | F. Endpoints | ¿Control de dispositivos de usuario? | Parcial: tabletas registradas con llave no extraíble y revocación; MDM = Cliente | `src/lib/auth/devices.ts`, `POLITICAS.md` §10 |
| — | F. Física | Seguridad física del centro de datos | Cliente | — |
