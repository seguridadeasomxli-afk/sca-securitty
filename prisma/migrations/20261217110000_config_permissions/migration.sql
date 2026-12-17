-- Permisos de configuración de módulos y catálogos (C4, docs/CONFIGURACION_MODULOS.md §8)
INSERT INTO "permissions" ("id", "key", "group", "description") VALUES
  ('perm_config.view', 'config.view', 'Configuración', 'Consultar la configuración de módulos y su historial'),
  ('perm_config.manage', 'config.manage', 'Configuración', 'Activar o desactivar módulos y valores de catálogo en sus sitios'),
  ('perm_config.build', 'config.build', 'Configuración', 'Construir catálogos, campos personalizados y plantillas (superadministrador)'),
  ('perm_config.approve', 'config.approve', 'Configuración', 'Aprobar cambios de configuración con doble control')
ON CONFLICT DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "roles" r, "permissions" p
WHERE (r."key" = 'SUPERADMIN' AND p."key" IN ('config.view', 'config.manage', 'config.build', 'config.approve'))
   OR (r."key" = 'SECURITY_MANAGER' AND p."key" IN ('config.view', 'config.manage', 'config.approve'))
   OR (r."key" = 'AUDITOR' AND p."key" = 'config.view')
ON CONFLICT DO NOTHING;
