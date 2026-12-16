# Índice de evidencias

Cada control tiene (1) prueba automatizada que corre en CI y (2) evidencia archivada aquí.
Para regenerar: ver el comando en cada fila.

| Evidencia | Qué demuestra | Cómo se regenera |
|---|---|---|
| `EVIDENCIAS/linea-base/*` | estado inicial: Gitleaks del historial, npm audit, Semgrep, prueba de `TRUNCATE` a la bitácora | ver `00_LINEA_BASE.md` |
| `EVIDENCIAS/ola1/npm-audit-sec004.txt` | dependencias sin vulnerabilidades altas tras las actualizaciones (SEC-004) | `npm audit --audit-level=high` |
| `EVIDENCIAS/ola2/bitacora-json-sec016.txt` | bitácora JSON con `requestId` y enmascarado (SEC-016) | arrancar la app y provocar errores |
| `EVIDENCIAS/ola3/contenedores-sec017.md` | 58 controles de contenedor, Trivy, SBOM (SEC-017) | `bash scripts/verificar-contenedores.sh` |
| `EVIDENCIAS/ola3/respaldos-sec018.md` | respaldo cifrado, restauración y RTO medido (SEC-018) | `bash scripts/respaldo.sh` + prueba de restauración |
| `EVIDENCIAS/ola3/pipeline-sec019.md` | pipeline de CI y pruebas de que bloquea ataques (SEC-019, SEC-029) | workflows `seguridad.yml`, `codeql.yml`, `zap.yml` |
| `EVIDENCIAS/ola4/matriz-autorizacion.{md,json}` | 810 celdas rol × ruta × sitio sin fallas (D-S28) | `MATRIZ_EVIDENCIA=1 npx playwright test tests/e2e/matriz-autorizacion.spec.ts` |
| `EVIDENCIAS/ola4/pruebas-ataque.md` | inventario ataque → prueba (D-S29) | `npm run test:security`, `npx playwright test tests/e2e/ataques.spec.ts` |
| `EVIDENCIAS/ola4/pentest-wstg.json` | pentest interno WSTG | `WSTG_EVIDENCIA=1 npx playwright test tests/e2e/wstg.spec.ts` |
| `EVIDENCIAS/ola4/caddy-metodos-sec031.txt` | métodos no permitidos → 405 en el borde (SEC-031) | Caddy con `deploy/Caddyfile` delante de la app |
| `sbom/sca-npm.cdx.json`, `sbom/sca-*-imagen.cdx.json` | inventario de componentes | job `contenedores` (`npm sbom`, Trivy CycloneDX) |
| `vex/sca.openvex.json` | justificación de avisos no explotables | revisión manual con fecha |
| `MATRICES.xlsx`, `docs/generados/*` | matrices e inventario generados del código | `npx tsx scripts/documentos-seguridad.ts` |
| `matriz-permisos.json` | rol × permiso vigilado en CI | `UPDATE_AUTHZ_MATRIX=1 npx vitest run tests/unit/authz-coverage.test.ts` |
