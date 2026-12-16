# Protección de rama y configuración de seguridad del repositorio (SEC-019, D-S27)

Lo hace un **administrador del repositorio** en GitHub (no se puede activar desde el código).
Tiempo estimado: 15 minutos. Al terminar, guardar capturas en `security/EVIDENCIAS/ola3/`.

## 1. Regla de protección de `main` (Settings → Rules → Rulesets → New branch ruleset)

| Opción | Valor |
|---|---|
| Nombre / estado | `main protegida` · **Active** |
| Target branches | `Include default branch` |
| Bypass list | **vacía** (ni administradores) |
| Restrict deletions | ✅ |
| Block force pushes | ✅ |
| Require linear history | ✅ |
| Require signed commits | ✅ (cada persona configura firma SSH o GPG en su cuenta) |
| Require a pull request before merging | ✅ · 1 aprobación · **Dismiss stale approvals** · **Require review from Code Owners** · **Require approval of the most recent push** · **Require conversation resolution** |
| Require status checks to pass | ✅ · **Require branches to be up to date** |

**Verificaciones obligatorias** (aparecen en la lista después de la primera ejecución del pipeline):

| Workflow | Verificación |
|---|---|
| seguridad | `Secretos (Gitleaks)` |
| seguridad | `Workflows (zizmor, actionlint)` |
| seguridad | `SAST (Semgrep)` |
| seguridad | `Dependencias (npm audit, OSV)` |
| seguridad | `Revisión de dependencias del PR` |
| seguridad | `Tipos, lint (eslint-plugin-security) y unitarias (matriz de autorización)` |
| seguridad | `Integración, seguridad y E2E (BD como producción)` |
| seguridad | `Imágenes (endurecimiento, Trivy, SBOM, firma)` |
| codeql | `CodeQL (javascript-typescript)` · `CodeQL (actions)` |
| Code scanning | **Require code scanning results**: CodeQL y Semgrep, umbral *High or higher* |

Con un solo mantenedor, GitHub no deja aprobar el propio PR: agregar un segundo revisor (o,
mientras tanto, desactivar solo la aprobación y conservar las verificaciones obligatorias;
documentarlo como riesgo aceptado).

## 2. Seguridad del código (Settings → Code security)
- **Dependency graph**, **Dependabot alerts** y **Dependabot security updates**: activados.
- **Secret scanning** + **Push protection**: activados (bloquea el `git push` con un secreto
  antes de que llegue al historial; Gitleaks en CI es la segunda capa).
- **Code scanning**: lo alimentan `codeql.yml` y Semgrep (no activar la configuración
  «default» para no duplicar CodeQL).
- **Private vulnerability reporting**: activado (coincide con `/.well-known/security.txt`).

## 3. Actions (Settings → Actions → General)
- *Actions permissions:* **Allow select actions**: las de GitHub y las verificadas
  (`actions/*`, `github/*`, `sigstore/*`); los workflows ya las fijan por SHA.
- *Workflow permissions:* **Read repository contents** (el `GITHUB_TOKEN` por omisión solo lee;
  cada job pide lo que necesita) y **sin** «Allow GitHub Actions to create and approve pull
  requests».
- *Fork pull request workflows:* **Require approval for all outside collaborators**.
- *Artifact and log retention:* 30 días.

## 4. Paquetes (GHCR)
El job `contenedores` publica `ghcr.io/<dueño>/<repo>/sca-app` y `…/sca-backup` en cada push a
`main`. En *Packages → Package settings*: visibilidad **Private** y acceso solo desde este
repositorio.

## 5. Desplegar por digest y verificar la firma
```bash
IMG=ghcr.io/<dueño>/<repo>/sca-app@sha256:<digest del resumen del job>
cosign verify "$IMG" \
  --certificate-identity-regexp '^https://github.com/<dueño>/<repo>/\.github/workflows/seguridad\.yml@refs/heads/main$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
cosign verify-attestation "$IMG" --type cyclonedx \
  --certificate-identity-regexp '^https://github.com/<dueño>/<repo>/\.github/workflows/seguridad\.yml@refs/heads/main$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com > /dev/null
```
Después, en `.env.prod`: `SCA_IMAGE=$IMG` (y `SCA_BACKUP_IMAGE` igual) y
`docker compose -f docker-compose.prod.yml --env-file .env.prod up -d`.

## 6. Si se filtra un secreto
1. **Rotarlo primero** (el historial ya está copiado en clones y cachés; borrarlo no basta):
   `AUTH_SECRET`/`ENCRYPTION_KEY` según `security/` (D-S05), contraseñas de BD con `ALTER ROLE`,
   llaves S3 en el proveedor, llave age según `security/RESPALDOS.md`.
2. Registrar el incidente y revisar la bitácora y los accesos del periodo expuesto.
3. Solo entonces, si hace falta, reescribir historial (`git filter-repo`) con la regla de
   protección desactivada temporalmente y documentada.
4. Nunca agregar el secreto a `.gitleaksignore`.

## 7. Revisión periódica (trimestral)
- Excepciones de `osv-scanner.toml` y `security/vex/sca.openvex.json` antes de su fecha límite
  (el CI falla al vencer).
- Alertas abiertas de Code Scanning y Dependabot; hallazgos informativos de Trivy en imágenes de
  terceros.
- Lista de CODEOWNERS y de personas con acceso de administrador.
