# CLAUDE.md — SCA (Sistema de Vigilancia y Control de Accesos)

## Resumen
Sistema web de producción para vigilancia y control de accesos en instalaciones logísticas
e industriales con múltiples sitios y casetas: registro de personas, vehículos ligeros y
transporte de carga (sellos, inspección CTPAT de 17 puntos, patio), monitor en vivo,
alertas, analítica y auditoría. Requerimiento original: ver `docs/` y el plan por fases abajo.

## Stack
- Next.js 15 (App Router, Server Actions) + TypeScript estricto
- Tailwind CSS 3 + componentes estilo shadcn/ui (`src/components/ui`) + lucide-react
- PostgreSQL 16 + Prisma 6 (`prisma/schema.prisma`)
- Auth.js v5 (credenciales + TOTP), Argon2id, sesiones JWT con inactividad
- Zod (cliente y servidor), date-fns + @date-fns/tz
- Redis (rate limit; BullMQ y pub/sub en fases 4–5), S3/MinIO para evidencias
- Vitest (unitarias), Playwright (E2E, fase 6)

## Comandos
| Acción | Comando |
|---|---|
| Infra local (postgres, redis, minio) | `docker compose up -d postgres redis minio minio-init` |
| Stack completo en Docker | `docker compose up --build` |
| Desarrollo | `npm run dev` (http://localhost:3000) |
| Migrar (dev) | `npm run db:migrate` |
| Migrar (prod) | `npm run db:deploy` |
| Seed demo (90 días) | `npm run db:seed` |
| Reiniciar BD + seed | `npm run db:reset` |
| Pruebas unitarias | `npm test` |
| Pruebas de integración (requiere BD con seed) | `npm run test:integration` |
| Tipos / lint | `npm run typecheck` · `npm run lint` |
| Build | `npm run build` |

## Estructura
```
prisma/            schema.prisma, migrations/, seed/ (generador determinístico)
src/app/           rutas App Router
  (auth)/login     inicio de sesión
  (app)/           área autenticada (layout con navegación por permisos)
    admin/         sitios, casetas, usuarios, roles y permisos, auditoría
    catalogos/     motor genérico de catálogos ([catalog]/...)
    perfil/        contraseña y 2FA
  api/             route handlers (auth, exportaciones, etc.)
src/lib/           dominio y utilidades de servidor
  auth/            config Auth.js (edge-safe y node), sesión, inactividad
  rbac/            permisos, roles por defecto, guardas (requirePermission)
  catalogs/        definiciones declarativas + acciones genéricas
  audit.ts         bitácora encadenada (hash)
  time.ts          conversión UTC ↔ zona del sitio
src/components/    ui/ (shadcn-style) y componentes de la app
tests/unit/        Vitest (unitarias)
tests/integration/ Vitest contra la BD (trigger de auditoría, índices, seed)
docs/              ERD, DECISIONES, manuales
```

## Convenciones
- **Idioma:** UI en español (México); código, tablas, variables y commits en inglés.
- **Fechas:** se guardan en UTC (`timestamptz`); se muestran con `formatSiteDateTime(date, site.timezone)`.
  Nunca usar `toLocaleString()` sin zona.
- **Autorización:** toda Server Action / route handler inicia con `requirePermission('x.y')`
  y filtra por `scopedSiteIds(user)`. El middleware solo verifica sesión.
- **Auditoría:** toda creación/edición/baja/exportación llama a `writeAudit()` en la misma
  transacción cuando sea posible.
- **Eliminación:** solo lógica (`deletedAt`). Los registros cerrados no se editan: se enmiendan.
- **Validación:** esquemas Zod compartidos en `src/lib/validation`; el servidor re-valida siempre.
- **Idempotencia:** los registros de caseta llevan `clientId` (UUID del dispositivo).
- Decisiones ante ambigüedad → `docs/DECISIONES.md` (D-xxx).
- Commits pequeños por funcionalidad, mensaje en inglés en imperativo.

## Usuarios demo (seed)
Contraseña para todos: `Demo2026!` — ver README para la lista completa.
`superadmin`, `seguridad`, `supervisor.mxl`, `guardia.mxl1`, `anfitrion.mxl`, `auditor`.

## Plan por fases
1. **Fase 1 – Base** ✅ proyecto, Docker, Prisma, autenticación (+2FA), RBAC, sitios,
   casetas, zonas, andenes, usuarios, catálogos, bitácora de auditoría, seed de demo
   (4 sitios, 2–3 casetas por sitio, 90 días de datos).
2. **Fase 2 – Caseta personas:** entrada/salida de empleados, visitantes, contratistas y
   proveedores; gafetes; fotos; pre-registro con QR; lista restringida.
3. **Fase 3 – Vehículos y carga:** vehículos ligeros, utilitarios, tractos y remolques,
   sellos, inspección de 17 puntos, inventario de patio.
4. **Fase 4 – Tiempo real:** monitor en vivo (SSE), alertas, reporte de evacuación,
   cierre de turno.
5. **Fase 5 – Analítica:** dashboard, drill-down, exportaciones, reportes programados.
6. **Fase 6 – Endurecimiento:** PWA offline, auditoría completa, retención de datos,
   E2E, OpenAPI, documentación de despliegue y manuales.

## Estado actual / pendientes conocidos
- Fase 1 completa (49 unitarias + 8 de integración + smoke E2E manual). Siguiente: Fase 2.
- Migraciones: usar `--create-only` y revisar el SQL; hay índices parciales y triggers
  creados a mano (D-021) que Prisma no conoce.
- Las fechas solo-día se guardan a las 12:00 UTC (D-018).
- La carga de fotos (MinIO) está configurada (`src/lib/storage.ts`) pero la UI de captura
  llega en la Fase 2.
