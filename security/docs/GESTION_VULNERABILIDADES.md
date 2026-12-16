# Gestión de vulnerabilidades

Versión 1.0 · 2026-12-16 · Complementa D-S17 (dependencias) y D-S27 (CI).

## 1. Fuentes de detección
| Fuente | Frecuencia | Bloquea |
|---|---|---|
| `npm audit --audit-level=high` (raíz y `deploy/backup`) | cada push/PR | sí |
| OSV-Scanner (lockfiles) | cada push/PR | sí |
| Dependency Review | cada PR | sí (altas) |
| Trivy sobre imágenes propias (`--exit-code 1`, HIGH/CRITICAL corregibles) | cada push/PR | sí |
| Trivy config (Dockerfile, compose) | cada push/PR | informativo |
| Semgrep (9 reglas propias bloqueantes + registro), CodeQL `security-extended` | cada push/PR / semanal | reglas propias sí |
| Gitleaks | cada push/PR | sí |
| ZAP baseline contra la app | nocturno | sí (`.zap/rules.tsv`) |
| Dependabot (npm, Docker, compose, acciones) | semanal | PR automático |
| Pentest WSTG automatizado (`tests/e2e/wstg.spec.ts`) y matriz de autorización | cada E2E | sí |
| Pentest externo | anual (alcance en `PENTEST.md`) | — |
| Reportes de terceros (`security.txt`, `/divulgacion`) | continuo | — |

## 2. Clasificación y plazos de corrección
Severidad CVSS v3.1/v4 ajustada al contexto (exposición, datos, explotabilidad conocida — KEV/EPSS).

| Severidad | Plazo máximo en producción | Ejemplo |
|---|---|---|
| Crítica | 72 horas (24 h si está en KEV o expuesta a Internet) | RCE en Next.js, bypass de autenticación |
| Alta | 14 días | XSS almacenado, IDOR entre sitios |
| Media | 45 días | falta de límite de tasa en un endpoint |
| Baja / informativa | 90 días o siguiente versión | encabezado faltante sin impacto |

## 3. Flujo
1. **Registrar**: hallazgo `SEC-xxx` en `security/REPORTE_HALLAZGOS.md` (o aviso de Dependabot/Code Scanning).
2. **Analizar**: ¿alcanzable desde el código? ¿afecta producción? Asignar dueño.
3. **Corregir**: actualizar o parchar; si la transitiva no tiene arreglo del padre → `overrides`
   en `package.json`. Commit `security: SEC-xxx …` con prueba de regresión y prueba del ataque.
4. **Verificar**: CI en verde; imagen nueva firmada; desplegar por digest.
5. **Cerrar**: estado «Corregido» con evidencia.

## 4. Excepciones (riesgo aceptado)
- Solo si no es explotable en SCA o no hay arreglo: declaración en `security/vex/sca.openvex.json`
  (justificación OpenVEX) **y** entrada en `osv-scanner.toml` con `ignoreUntil` ≤ 6 meses; decisión D-Sxx.
- Vigente: GHSA-c6wh-w8c3-cv3g (glob vía exceljs; la app no usa la CLI) hasta 2027-03-31.
- Prohibido `.gitleaksignore` para secretos reales (se rotan).

## 5. Imágenes base
Fijadas por digest; Dependabot propone el nuevo digest; Trivy decide. Si upstream no publica la
corrección (caso SEC-029) se cambia de base.

## 6. Métricas (revisión trimestral)
Vulnerabilidades abiertas por severidad, tiempo medio de corrección, excepciones vigentes y
vencidas, porcentaje de dependencias al día.
