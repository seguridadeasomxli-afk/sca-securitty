-- Configuración de módulos y acciones por niveles (docs/CONFIGURACION_MODULOS.md, D-056 a D-062).
-- Aditiva: sin filas de configuración todo queda activo como antes.

-- CreateEnum
CREATE TYPE "ConfigLevel" AS ENUM ('PLATFORM', 'ORGANIZATION', 'SITE', 'CHECKPOINT', 'ROLE', 'USER');

-- CreateEnum
CREATE TYPE "ModuleState" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ConfigRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'APPLIED', 'CANCELLED');

-- CreateTable
CREATE TABLE "modules" (
    "key" TEXT NOT NULL,
    "parentKey" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "icon" TEXT NOT NULL DEFAULT '',
    "sortOrder" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "scope" TEXT NOT NULL DEFAULT 'checkpoint',
    "dependsOn" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "mandatory" BOOLEAN NOT NULL DEFAULT false,
    "defaultEnabled" BOOLEAN NOT NULL DEFAULT true,
    "closesOpen" BOOLEAN NOT NULL DEFAULT false,
    "retiredAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "modules_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "module_settings" (
    "id" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "level" "ConfigLevel" NOT NULL,
    "targetId" TEXT NOT NULL,
    "siteId" TEXT,
    "state" "ModuleState" NOT NULL,
    "validFrom" TIMESTAMPTZ(3),
    "validUntil" TIMESTAMPTZ(3),
    "schedule" JSONB,
    "allowCloseOpen" BOOLEAN NOT NULL DEFAULT true,
    "reason" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "module_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "config_changes" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT NOT NULL,
    "siteId" TEXT,
    "requestId" TEXT,

    CONSTRAINT "config_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "config_versions" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "config_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "config_templates" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "system" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "config_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "config_template_items" (
    "templateId" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "state" "ModuleState" NOT NULL,
    "schedule" JSONB,

    CONSTRAINT "config_template_items_pkey" PRIMARY KEY ("templateId","moduleKey")
);

-- CreateTable
CREATE TABLE "config_change_requests" (
    "id" TEXT NOT NULL,
    "status" "ConfigRequestStatus" NOT NULL DEFAULT 'PENDING',
    "change" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "siteId" TEXT,
    "requestedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewNote" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMPTZ(3),

    CONSTRAINT "config_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "module_settings_level_targetId_idx" ON "module_settings"("level", "targetId");

-- CreateIndex
CREATE INDEX "module_settings_siteId_idx" ON "module_settings"("siteId");

-- CreateIndex
CREATE UNIQUE INDEX "module_settings_moduleKey_level_targetId_key" ON "module_settings"("moduleKey", "level", "targetId");

-- CreateIndex
CREATE INDEX "config_changes_entityType_entityId_at_idx" ON "config_changes"("entityType", "entityId", "at");

-- CreateIndex
CREATE INDEX "config_changes_at_idx" ON "config_changes"("at");

-- CreateIndex
CREATE INDEX "config_changes_siteId_idx" ON "config_changes"("siteId");

-- CreateIndex
CREATE UNIQUE INDEX "config_templates_key_key" ON "config_templates"("key");

-- CreateIndex
CREATE INDEX "config_change_requests_status_createdAt_idx" ON "config_change_requests"("status", "createdAt");

-- CreateIndex
CREATE INDEX "config_change_requests_siteId_idx" ON "config_change_requests"("siteId");

-- AddForeignKey
ALTER TABLE "modules" ADD CONSTRAINT "modules_parentKey_fkey" FOREIGN KEY ("parentKey") REFERENCES "modules"("key") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "module_settings" ADD CONSTRAINT "module_settings_moduleKey_fkey" FOREIGN KEY ("moduleKey") REFERENCES "modules"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "module_settings" ADD CONSTRAINT "module_settings_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "module_settings" ADD CONSTRAINT "module_settings_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "config_changes" ADD CONSTRAINT "config_changes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "config_template_items" ADD CONSTRAINT "config_template_items_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "config_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "config_template_items" ADD CONSTRAINT "config_template_items_moduleKey_fkey" FOREIGN KEY ("moduleKey") REFERENCES "modules"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "config_change_requests" ADD CONSTRAINT "config_change_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "config_change_requests" ADD CONSTRAINT "config_change_requests_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Contador global de configuración (llave de caché, D-059)
INSERT INTO "config_versions" ("id", "version", "updatedAt") VALUES (1, 0, CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING;

-- Historial de cambios inmutable (revertir = cambio nuevo; nunca se edita ni borra)
CREATE TRIGGER config_changes_immutable BEFORE UPDATE OR DELETE ON "config_changes" FOR EACH ROW EXECUTE FUNCTION sca_immutable_row();
CREATE TRIGGER config_changes_no_truncate BEFORE TRUNCATE ON "config_changes" FOR EACH STATEMENT EXECUTE FUNCTION sca_deny_truncate();

-- RLS por sitio. Las filas sin sitio (plataforma, organización, rol, usuario) se leen siempre,
-- pero solo las escribe un proceso sin alcance de sitio (usuario de toda la organización).
CREATE OR REPLACE FUNCTION sca_site_or_global(site text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT site IS NULL OR sca_site_allowed(site)
$$;
CREATE OR REPLACE FUNCTION sca_site_write_allowed(site text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN site IS NULL THEN coalesce(current_setting('sca.site_ids', true), '') = '' ELSE sca_site_allowed(site) END
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['module_settings', 'config_changes', 'config_change_requests']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY site_scope ON %I USING (sca_site_or_global("siteId")) WITH CHECK (sca_site_write_allowed("siteId"))', t);
  END LOOP;
END $$;

-- Privilegios (D-055: roles de esta base)
DO $$
DECLARE app text := sca_role('app');
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app) THEN
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON "config_changes" FROM %I', app);
    EXECUTE format('REVOKE DELETE, TRUNCATE ON "modules", "config_versions" FROM %I', app);
  END IF;
END $$;
