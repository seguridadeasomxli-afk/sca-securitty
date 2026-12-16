# Evaluación de impacto en la privacidad (PIA)

Versión 1.0 · 2026-12-16 · Marco: Ley Federal de Protección de Datos Personales en Posesión de
los Particulares (LFPDPPP, México) y su reglamento; referencia ISO/IEC 29134.
Responsable del tratamiento: la empresa operadora de los sitios (completar razón social y
datos del oficial de privacidad antes de producción).

## 1. Descripción del tratamiento

SCA registra quién entra y sale de instalaciones logísticas e industriales (empleados,
visitantes, contratistas, proveedores y choferes), sus vehículos y la carga, para seguridad
física, cumplimiento CTPAT/OEA, evacuación y auditoría.

## 2. Inventario de datos personales

El detalle por tabla y campo, con su cifrado y aislamiento, se **genera del código**:
`security/docs/generados/INVENTARIO_DATOS.md` (y la hoja «Inventario de datos» de `MATRICES.xlsx`).

| Categoría | Titulares | Datos | Finalidad | Base de licitud | Protección |
|---|---|---|---|---|---|
| Identificación | externos | nombre, tipo y número de identificación | control de acceso, lista restringida | consentimiento (aviso aceptado en caseta) e interés legítimo de seguridad | número cifrado por sobre + índice ciego; enmascarado en pantallas |
| Contacto | externos, empleados | teléfono, correo | aviso al anfitrión, envío de QR | consentimiento / relación laboral | teléfono cifrado |
| Licencia federal | choferes | número de licencia | requisito de transporte | cumplimiento normativo | cifrado + índice ciego |
| Imagen | externos | foto de la persona y de la identificación | verificar identidad | consentimiento | evidencias reencodificadas sin EXIF, URL firmada por usuario, marca de agua, RLS |
| Firma | externos, oficiales | firma manuscrita digitalizada | aceptación de reglamento, entrega de turno | consentimiento / relación laboral | evidencia firmada por usuario |
| Vehículo | externos, empleados | placas | control vehicular y de patio | interés legítimo | acceso por sitio |
| Navegación técnica | usuarios del sistema | IP, navegador, sesiones | seguridad de la cuenta | interés legítimo | retención limitada a sesiones y bitácora |

**Datos sensibles (art. 3 VI LFPDPPP):** no se recaban (salud, origen, creencias). La foto no se
usa para biometría.

## 3. Ciclo de vida y retención

| Dato | Plazo por omisión | Mecanismo | Configurable en |
|---|---|---|---|
| Foto de identificación de externos | 90 días | `runRetention()` purga el objeto y marca `purgedAt` | Administración → Configuración (`retention.visitorIdPhotoDays`) |
| Foto de visitantes | 365 días | `runRetention()` | `retention.visitorPhotoDays` |
| Registros de acceso | 5 años, luego anonimizados (se conserva el hecho operativo) | `runRetention()`; trigger permite solo anonimización | `retention.accessRecordYears` |
| Respaldos | 35 días (Object Lock) | rotación automática | `security/RESPALDOS.md` |
| Bitácora de auditoría | permanente (inmutable) | no guarda valores completos de campos cifrados | — |

Derechos ARCO: Administración → Privacidad (búsqueda del titular, exportación, anonimización),
auditado; `src/lib/privacy/arco.ts` (D-050).

## 4. Evaluación de riesgos para los titulares

| Riesgo | Prob. | Impacto | Controles | Residual |
|---|---|---|---|---|
| Filtración de identificaciones por acceso indebido de un usuario | Media | Alto | permisos, alcance por sitio + RLS, vista auditada, marca de agua, cuotas de exportación | Bajo |
| Filtración por robo de BD o respaldo | Baja | Alto | cifrado de campos, respaldos age, BD sin puertos publicados | Bajo |
| Uso para fines distintos (perfilado de visitantes) | Baja | Medio | analítica agregada; detalle con permiso y auditoría | Bajo |
| Conservación excesiva | Media | Medio | retención automática diaria con auditoría `PURGE` | Bajo |
| Inexactitud (registro erróneo) | Media | Bajo | enmiendas con doble control (D-051) | Bajo |
| Transferencia a terceros (correo, S3) | Media | Medio | SMTP solo para avisos; S3 recibe solo archivos cifrados | Bajo |

## 5. Aviso de privacidad y consentimiento

- El oficial confirma en caseta que la persona leyó el reglamento y el aviso; se guarda fecha y
  versión del aviso (`privacyAcceptedAt`, `privacyNoticeVersion`). La versión vigente se define
  en Configuración.
- **Pendiente del responsable:** texto del aviso integral y simplificado (cartel en caseta),
  medios para ARCO y datos del departamento de privacidad.

## 6. Conclusión y acciones

El tratamiento es proporcional a la finalidad de seguridad física. Riesgo residual **bajo**,
condicionado a: (1) publicar el aviso de privacidad, (2) mantener activa la retención,
(3) revisar trimestralmente las vistas de identificaciones y exportaciones masivas en
Auditoría, (4) repetir esta PIA ante nuevas categorías de datos o finalidades.
