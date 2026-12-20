<!-- Generado por scripts/documentos-seguridad.ts: no editar a mano. -->

# Inventario de datos (generado desde el esquema y la BD)

Fuente: modelo de Prisma (`prisma/schema.prisma`), campos cifrados de
`src/lib/security/field-crypto.ts` (`ENCRYPTED_FIELDS`) y catálogo de PostgreSQL (RLS y triggers).
Las evidencias (fotos de persona e identificación, firmas, fotos de sellos e inspección) viven
fuera de la BD (disco o S3) y se referencian en `evidences`; su retención está en `security/docs/PIA.md`.

- Tablas: 76; con `siteId`: 33; con RLS: 19.
- Tablas con datos personales: 17; campos cifrados: 8.

| Tabla | Modelo | siteId | Aislamiento por sitio | Campos personales | Categoría | Triggers de integridad |
|---|---|---|---|---|---|---|
| access_levels | AccessLevel |  |  |  |  |  |
| access_records | AccessRecord | sí | FORCE RLS | fullNameSnapshot, idNumber (cifrado + índice ciego) | nombre (copia en el registro), número de identificación | access_records_guard, access_records_no_truncate |
| alerts | Alert | sí | FORCE RLS |  |  |  |
| audit_logs | AuditLog |  |  | ip, userAgent | dirección IP, navegador | audit_logs_no_truncate, audit_logs_no_update_delete |
| auth_challenges | AuthChallenge |  |  |  |  |  |
| backup_runs | BackupRun |  |  |  |  | backup_runs_immutable |
| badges | Badge | sí |  |  |  |  |
| cargo_access | CargoAccess | sí | FORCE RLS | licenseNumber (cifrado + índice ciego), companions | licencia federal, acompañantes |  |
| catalog_restrictions | CatalogRestriction | sí | FORCE RLS |  |  |  |
| checkpoints | Checkpoint | sí |  |  |  |  |
| companies | Company |  |  | phone, email | teléfono, correo |  |
| config_change_requests | ConfigChangeRequest | sí | FORCE RLS |  |  |  |
| config_changes | ConfigChange | sí | FORCE RLS |  |  | config_changes_immutable, config_changes_no_truncate |
| config_template_items | ConfigTemplateItem |  |  |  |  |  |
| config_templates | ConfigTemplate |  |  |  |  |  |
| config_versions | ConfigVersion |  |  |  |  |  |
| custom_catalog_fields | CustomCatalogField |  |  |  |  |  |
| custom_catalog_values | CustomCatalogValue | sí | FORCE RLS |  |  | custom_catalog_values_guard |
| custom_catalogs | CustomCatalog |  |  |  |  |  |
| custom_field_bindings | CustomFieldBinding | sí | FORCE RLS |  |  |  |
| custom_field_definitions | CustomFieldDefinition |  |  |  |  |  |
| declared_items | DeclaredItem |  |  |  |  |  |
| device_outages | DeviceOutage |  |  |  |  |  |
| devices | Device |  |  |  |  |  |
| dock_calls | DockCall | sí | FORCE RLS |  |  |  |
| docks | Dock | sí |  |  |  |  |
| documents | Document |  |  |  |  |  |
| driver_profiles | DriverProfile |  |  | licenseNumber (cifrado + índice ciego) | licencia federal |  |
| employees | Employee | sí |  | fullName, email, phone (cifrado) | nombre, correo, teléfono |  |
| evidences | Evidence | sí | FORCE RLS |  |  |  |
| exception_authorizations | ExceptionAuthorization | sí | FORCE RLS |  |  | exception_authorizations_immutable |
| identification_types | IdentificationType | sí |  |  |  |  |
| inspection_items | InspectionItem |  |  |  |  | inspection_items_immutable |
| inspections | Inspection |  |  |  |  | inspections_immutable |
| known_login_devices | KnownLoginDevice |  |  | userAgent, ip | navegador, dirección IP |  |
| mfa_recovery_codes | MfaRecoveryCode |  |  |  |  |  |
| module_settings | ModuleSetting | sí | FORCE RLS |  |  |  |
| modules | Module |  |  |  |  |  |
| movement_types | MovementType | sí |  |  |  |  |
| muster_checks | MusterCheck |  |  |  |  |  |
| muster_events | MusterEvent | sí | FORCE RLS |  |  |  |
| notifications | Notification |  |  |  |  |  |
| operation_types | OperationType | sí |  |  |  |  |
| organizations | Organization |  |  |  |  |  |
| overstay_rules | OverstayRule | sí |  |  |  |  |
| password_reset_tokens | PasswordResetToken |  |  | ip | dirección IP |  |
| pension_seals | PensionSeal | sí | FORCE RLS |  |  | pension_seals_immutable, pension_seals_no_truncate |
| pension_stays | PensionStay | sí | FORCE RLS | licenseNumber (cifrado + índice ciego) | licencia federal |  |
| permissions | Permission |  |  |  |  |  |
| persons | Person |  |  | fullName, idNumber (cifrado + índice ciego), phone (cifrado), email | nombre, número de identificación, teléfono, correo |  |
| record_amendments | RecordAmendment |  |  |  |  | record_amendments_guard |
| restricted_entries | RestrictedEntry | sí |  | fullName, idNumber (cifrado + índice ciego), plate | nombre, número de identificación, placa |  |
| role_permissions | RolePermission |  |  |  |  |  |
| roles | Role |  |  |  |  |  |
| scheduled_reports | ScheduledReport |  |  |  |  |  |
| seals | Seal |  |  |  |  | seals_immutable, seals_no_truncate |
| security_alerts | SecurityAlert |  |  |  |  |  |
| shift_handovers | ShiftHandover |  |  |  |  |  |
| shift_log_entries | ShiftLogEntry |  |  |  |  |  |
| shifts | Shift | sí |  |  |  |  |
| shipments | Shipment | sí |  |  |  |  |
| sites | Site |  |  |  |  |  |
| system_settings | SystemSetting |  |  |  |  |  |
| trailers | Trailer |  |  | plate | placa |  |
| user_checkpoints | UserCheckpoint |  |  |  |  |  |
| user_sessions | UserSession |  |  | ip, userAgent | dirección IP, navegador |  |
| user_sites | UserSite | sí |  |  |  |  |
| users | User |  |  | email, username | correo, usuario |  |
| utility_trips | UtilityTrip | sí | FORCE RLS |  |  |  |
| vehicle_access | VehicleAccess | sí | FORCE RLS | plate | placa |  |
| vehicles | Vehicle |  |  | plate | placa |  |
| visit_reasons | VisitReason | sí |  |  |  |  |
| visits | Visit | sí | FORCE RLS | visitorName, visitorEmail | nombre del visitante, correo del visitante |  |
| webauthn_credentials | WebAuthnCredential |  |  |  |  |  |
| yard_stays | YardStay | sí | FORCE RLS |  |  |  |
| zones | Zone | sí |  |  |  |  |
