# Arquitectura y fronteras de confianza

Versión 1.0 · 2026-12-16 · Dueño: responsable de seguridad de SCA.
Complementa `docs/ERD.md` (modelo de datos) y `security/docs/generados/` (permisos, rutas e
inventario generados del código).

## 1. Vista de despliegue (producción, `docker-compose.prod.yml`)

```mermaid
flowchart LR
  subgraph Internet
    U[Navegadores: oficinas, anfitriones]
    T[Tabletas de caseta registradas]
    V[Visitante: correo con QR]
  end
  subgraph Host["Servidor (Docker, red edge + red data interna)"]
    P[proxy · Caddy<br/>TLS 1.2+/HSTS · único puerto publicado 80/443]
    A[app · Next.js 16 distroless<br/>usuario 65532, solo lectura]
    R[(redis · contraseña<br/>cuotas, candados, BullMQ)]
    D[(postgres 16<br/>SCRAM · RLS por sitio)]
    C[clamav · opcional]
    B[backup · pg_dump + age]
    E[(volumen evidencias)]
  end
  S3[(S3 Object Lock<br/>COMPLIANCE 35 días)]
  M[SMTP]
  U -- HTTPS --> P
  T -- HTTPS + petición firmada ECDSA --> P
  P --> A
  A -- sca_app --> D
  A --> R
  A --> E
  A -. INSTREAM .-> C
  A -. avisos .-> M
  B -- sca_backup (solo lectura) --> D
  B -- cifrado age --> S3
  M -. QR firmado .-> V
```

| Componente | Imagen (fijada por digest) | Privilegios | Red |
|---|---|---|---|
| proxy | `caddy:2-alpine` | `read_only`, `cap_drop: ALL` + `NET_BIND_SERVICE`, `no-new-privileges`, quita `Server`/`Via`, cuerpo ≤ 12 MB | edge (publica 80/443) |
| app | `distroless/nodejs22-debian13:nonroot` | 65532, `read_only`, `no-new-privileges`, `pids_limit` | edge + data |
| postgres | postgres:16 | superusuario solo para administrar; app con `sca_app` | data (interna) |
| redis | redis | `requirepass`, sin puertos publicados | data |
| backup | propia (`deploy/backup`) | `sca_backup`, solo llaves públicas age | data + salida a S3 |
| clamav | clamav | opcional, falla cerrada | data |
| tools | misma imagen de la app | se ejecuta solo para migrar/seed/bootstrap | data |

Verificación automática de 58 controles de contenedor: `scripts/verificar-contenedores.sh` (D-S25).

## 2. Capas de la aplicación

| Capa | Dónde | Control principal |
|---|---|---|
| Borde | `src/proxy.ts` | sesión presente, CSP con nonce, encabezados por ruta, límite de cuerpo (413), `X-Request-Id` |
| Página / acción / API | `src/app` | `requirePagePermission` / `requirePermission` / `getCurrentUser` (sesión de servidor + MFA), `requireRecentAuth` en acciones sensibles, cuotas |
| Dominio | `src/lib/*/service.ts` | filtro por sitio (`scopedSiteIds`, `siteAllowed`), reglas puras (`rules.ts`), transacción con `writeAudit()` |
| Datos | PostgreSQL | rol `sca_app` sin DDL; RLS `site_scope` con `FORCE`; triggers de inmutabilidad (bitácora, sellos, inspecciones, autorizaciones, registros cerrados); cifrado por sobre de campos sensibles (extensión de Prisma) |
| Evidencias | `src/lib/storage.ts` | reencodificación, sin EXIF, antivirus, URL firmada por usuario, sitio revalidado y RLS |

## 3. Fronteras de confianza

| # | Frontera | Qué la cruza | Controles |
|---|---|---|---|
| FC1 | Internet → proxy | todo el tráfico | TLS, HSTS preload, límites de cuerpo, encabezados |
| FC2 | Navegador → app | cookies de sesión, Server Actions | `__Host-` + `SameSite=Strict` + HttpOnly; verificación de origen de Next y `isSameOrigin()` en route handlers |
| FC3 | Tableta → app | entradas/salidas en línea y sin conexión | llave ECDSA no extraíble por tableta, reto de un solo uso, petición firmada, hora de captura solo dentro de un corte registrado |
| FC4 | App → BD | consultas | rol de mínimo privilegio, RLS, `statement_timeout`, triggers |
| FC5 | App → almacenamiento | evidencias | llave del objeto generada por el servidor, nunca de la URL |
| FC6 | Respaldo → S3 | volcados cifrados | age con llave pública; Object Lock COMPLIANCE |
| FC7 | CI/CD → registro | imágenes | acciones fijadas por SHA, Trivy bloqueante, SBOM, firma Cosign sin llaves (D-S27) |
| FC8 | Visitante → caseta | QR de cita, gafete | HMAC sobre token, sitio y horario; verificación en línea (D-S24) |

## 4. Flujos de datos críticos

1. **Entrada de persona en caseta:** oficial (tableta registrada, PIN o contraseña) → Server
   Action con cuota → `registerEntry` (lista restringida, documentos, gafete) → transacción
   (registro + evidencias + auditoría encadenada + `pg_notify`) → monitor (SSE revalida sesión cada 30 s).
2. **Salida de carga con sellos:** comparación de sellos sin revelar el esperado al oficial →
   bloqueo y alerta → liberación remota por supervisor con `seal.release` + reautenticación.
3. **Analítica y exportación:** filtro de la app + `withSiteScope` (RLS) → cuota de exportación,
   alerta `MASS_EXPORT`, auditoría.
4. **Respaldo:** `pg_dump` horario como `sca_backup` → age → disco local + S3 inmutable →
   registro en `backup_runs` → monitor de respaldos en la app.

## 5. Identidades y secretos

| Secreto | Dónde vive | Rotación |
|---|---|---|
| `AUTH_SECRET`, `ENCRYPTION_KEY` (raíz de HKDF por propósito, `src/lib/keys.ts`) | `.env.prod` del servidor (permisos 600) | ver `POLITICAS.md` §4 |
| Contraseñas de BD (`sca`, `sca_app`, `sca_readonly`, `sca_backup`) y Redis | `.env.prod` | anual o ante incidente |
| Llave privada age maestra | fuera del servidor, dos custodios | ante salida de un custodio |
| Llaves de tabletas | no extraíbles en el navegador de la tableta | revocación desde Administración |
| Credenciales S3 del respaldo | solo en el contenedor `backup` | anual |

`src/lib/config-check.ts` impide arrancar en producción con secretos de ejemplo, débiles o repetidos.
