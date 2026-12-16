# Paquete documental de seguridad (§18)

Índice de los entregables de la fase de seguridad. Los marcados **(generado)** salen del código y
de la BD con `npx tsx scripts/documentos-seguridad.ts`; `tests/security/documentos.test.ts` falla
si quedan desactualizados (D-S30).

| Entregable §18 | Documento |
|---|---|
| Matrices (`.md` y `.xlsx`) | `security/MATRICES.xlsx` **(generado)**: rol × permiso, páginas, APIs, Server Actions, rol × ruta × sitio (810 celdas), ataques → pruebas, hallazgos, inventario de datos · versiones `.md`: `generados/PERMISOS.md`, `generados/RUTAS.md`, `../EVIDENCIAS/ola4/matriz-autorizacion.md`, `../EVIDENCIAS/ola4/pruebas-ataque.md` |
| Modelo de amenazas STRIDE / LINDDUN | `MODELO_AMENAZAS.md` |
| Arquitectura | `ARQUITECTURA.md` (+ `docs/ERD.md`) |
| Permisos generados desde el código | `generados/PERMISOS.md`, `generados/RUTAS.md` **(generado)**, `../matriz-permisos.json` |
| Inventario de datos | `generados/INVENTARIO_DATOS.md` **(generado)** |
| Evaluación de impacto de privacidad | `PIA.md` |
| Políticas | `POLITICAS.md` |
| Respuesta a incidentes | `RESPUESTA_INCIDENTES.md` |
| Recuperación ante desastres | `DRP.md` (+ `../RESPALDOS.md`) |
| Gestión de vulnerabilidades | `GESTION_VULNERABILIDADES.md` |
| Guía de hardening | `GUIA_HARDENING.md` (+ `../PROTECCION_RAMAS.md`) |
| Alcance y resultados del pentest (WSTG) | `PENTEST.md` |
| Cuestionario SIG Lite / CAIQ | `CUESTIONARIO_SIG_CAIQ.md` |
| SBOM | `../sbom/` (CycloneDX: dependencias npm e imágenes app y respaldo; en CI se adjunta firmado a cada imagen) · VEX: `../vex/sca.openvex.json` |
| Evidencias | `INDICE_EVIDENCIAS.md` |
| Hallazgos y decisiones | `../REPORTE_HALLAZGOS.md`, `../DECISIONES_SEGURIDAD.md`, `../00_LINEA_BASE.md` |
