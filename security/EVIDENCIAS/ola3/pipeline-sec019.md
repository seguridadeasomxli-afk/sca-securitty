# Evidencia SEC-019 / SEC-029 — pipeline de seguridad (3.3)

Fecha: 2026-12-16. Herramientas con las mismas versiones y digests que usa el CI
(`.github/workflows/seguridad.yml`), ejecutadas localmente sobre el commit de esta ola. La
evidencia de las ejecuciones en GitHub (incluidas la firma Cosign y las verificaciones
obligatorias) se agrega después del primer run en `main`.

## Resultados sobre el código

| Control | Herramienta (versión) | Resultado |
|---|---|---|
| Secretos en todo el historial (75 commits) | Gitleaks 8.30.1 | 0 hallazgos tras revisión: 20 iniciales = 16 valores sintéticos en `tests/unit/` + 4 aceptados por huella en `.gitleaksignore` (TOTP de demo ×2, lista de valores prohibidos de `config-check`, llave de ejemplo histórica de SEC-025) |
| Reglas propias (9) | Semgrep 1.188.0 | `semgrep --test`: 9/9 reglas detectan sus casos de ataque y no marcan los válidos; escaneo de `src scripts deploy prisma`: 0 hallazgos |
| eslint-plugin-security 4.2.1 | ESLint 9 | 9 errores iniciales → 0: 3 regex reescritos (`classifyScan` sin `.*` y con límite de 512 caracteres, `isReservedAddress` por etiquetas, catálogo sin `new RegExp`), 2 acotados con comentario de revisión, 4 en pruebas/scripts (constantes propias) |
| Dependencias | npm audit (alto) | 0 (app y respaldos) |
| Dependencias | OSV-Scanner 2.7.1 (BD sin conexión) | 1 media (`glob` 7.2.3, GHSA-c6wh-w8c3-cv3g) ya declarada `not_affected` en VEX desde SEC-004 → excepción con fecha límite 2027-03-31; resultado: sin problemas |
| Workflows | zizmor 1.33.1 · actionlint 1.7.12 | 0 hallazgos en los 3 workflows |
| Dockerfiles | Trivy 0.77.0 `config` | 0 altas/críticas |
| Matriz de autorización | `tests/unit/authz-coverage.test.ts` | 18 rutas de API y 28 archivos de Server Actions con guarda (5 rutas y 2 archivos públicos justificados); matriz rol × permiso fijada en `security/matriz-permisos.json` |
| Cadena de suministro | `tests/unit/supply-chain.test.ts` | 26 pruebas: acciones por SHA, imágenes por digest, permisos mínimos, sin `pull_request_target`, excepciones OSV con VEX y fecha |
| Pipeline de pruebas | `scripts/ci-pruebas.sh` sobre PostgreSQL nuevo (dueño **sin** superusuario) + Redis | integración 48/48, seguridad 134/134, E2E 20/20 |
| DAST | ZAP 2.17.1 baseline (`.zap/rules.tsv`) | FAIL 0 · WARN 0 · PASS 56 · 2 excepciones revisadas · 4 informativas |

## Imágenes (Trivy 0.77.0, altas/críticas con corrección disponible)

| Imagen | Antes | Después |
|---|---|---|
| `sca-app` | **8** (Debian 12.13: `libssl3` CVE-2026-31789 crítica + 6 altas, `libc6`) | **0** (distroless Debian 13.8) |
| `sca-backup` | **26** (`gosu`: Go stdlib) | **0** (Alpine 3.25, `gosu` eliminado) |
| `postgres:16-alpine` (terceros) | 26 (`gosu`: Go stdlib) | informativo: digest más reciente publicado; `gosu` solo baja privilegios al iniciar; sin puertos publicados |
| `redis:7-alpine` (terceros) | 7 (busybox, OpenSSL) | informativo: sin reconstrucción upstream; red interna, sin capacidades |
| `caddy:2-alpine` (terceros) | 9 (busybox, OpenSSL de Alpine sin uso por Caddy; `x/net`, `compress`) | informativo: digest más reciente publicado; Dependabot lo sube en cuanto se reconstruya |

SBOM CycloneDX: `security/sbom/sca-npm.cdx.json`, `security/sbom/sca-app-imagen.cdx.json`,
`security/sbom/sca-backup-imagen.cdx.json` (en CI se generan en cada ejecución y se adjuntan a
la imagen firmada en GHCR).

## Prueba de que el ataque falla

| Ataque / regresión | Resultado |
|---|---|
| Commit con llave de AWS nueva (`AKIA…` + secreto) en una copia del repositorio | Gitleaks: `aws-access-token` + `generic-api-key` → código 1 (job rojo) |
| Ruta de API sin guarda (`GET` que devuelve datos) y Server Action sin `requirePermission` | `authz-coverage`: «sin guarda» en ambas → falla |
| `$queryRawUnsafe` con interpolación, `console.log` en servidor, `createDecipheriv` GCM sin `authTagLength`, `eval`, `Math.random` como token, búsqueda directa por `badgeCode`, `===` con firma, `exec` con shell, `dangerouslySetInnerHTML` | Semgrep `--test`: los 9 detectados |
| Workflow con `pull_request_target`, checkout del código del PR, `${{ github.event.pull_request.title }}` en `run:` y acción por etiqueta | zizmor: `dangerous-triggers`, `template-injection`, `unpinned-uses` (+2 avisos) → código 14 |
| Acción `@v4` o imagen sin digest | `supply-chain.test.ts`: detectadas |
| Sitio sin encabezados de seguridad (servidor de prueba) | ZAP: FAIL ×4 (clickjacking, `X-Content-Type-Options`, versión en `Server`, sin CSP) → código 1 |
| Lectura de escáner de 600 000 caracteres (`/v/` repetido) y correo de 1 MB | `classifyScan` < 50 ms y recortado a 512; `isReservedAddress` < 200 ms |
| Imagen base con CVE crítica corregible | Trivy `--exit-code 1` en la imagen anterior; 0 con la nueva base |
