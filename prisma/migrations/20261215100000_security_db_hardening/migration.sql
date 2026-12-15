-- SEC-003 / SEC-020 · Integridad y mínimo privilegio a nivel base de datos (D-S09, D-S10).
-- Estos objetos no los conoce Prisma: no los elimines al generar migraciones nuevas.

-- 1) Bitácora: tampoco se puede vaciar con TRUNCATE (el trigger por fila no lo cubre).
CREATE OR REPLACE FUNCTION sca_deny_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% es de solo inserción (TRUNCATE no permitido)', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON "audit_logs" FOR EACH STATEMENT EXECUTE FUNCTION sca_deny_truncate();

-- 2) Evidencia operativa inmutable: sellos, inspecciones CTPAT, autorizaciones de excepción.
CREATE OR REPLACE FUNCTION sca_immutable_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% es inmutable (operación % no permitida)', TG_TABLE_NAME, TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER seals_immutable BEFORE UPDATE OR DELETE ON "seals" FOR EACH ROW EXECUTE FUNCTION sca_immutable_row();
CREATE TRIGGER seals_no_truncate BEFORE TRUNCATE ON "seals" FOR EACH STATEMENT EXECUTE FUNCTION sca_deny_truncate();
CREATE TRIGGER inspections_immutable BEFORE UPDATE OR DELETE ON "inspections" FOR EACH ROW EXECUTE FUNCTION sca_immutable_row();
CREATE TRIGGER inspection_items_immutable BEFORE UPDATE OR DELETE ON "inspection_items" FOR EACH ROW EXECUTE FUNCTION sca_immutable_row();
CREATE TRIGGER exception_authorizations_immutable BEFORE UPDATE OR DELETE ON "exception_authorizations" FOR EACH ROW EXECUTE FUNCTION sca_immutable_row();

-- 3) Enmiendas: solo se revisa una enmienda pendiente; nunca se borran.
CREATE OR REPLACE FUNCTION record_amendments_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status <> 'PENDING' THEN
    RAISE EXCEPTION 'record_amendments: solo se revisa una enmienda pendiente' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW."reviewedById" IS NOT NULL AND NEW."reviewedById" = NEW."requestedById" THEN
    RAISE EXCEPTION 'record_amendments: quien solicita no puede autorizar' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER record_amendments_guard BEFORE UPDATE OR DELETE ON "record_amendments" FOR EACH ROW EXECUTE FUNCTION record_amendments_guard();

-- 4) Registros de acceso cerrados o negados: inmutables salvo
--    a) confirmación tardía del anfitrión (hostConfirmedAt de NULL a valor),
--    b) anonimización (retención / ARCO): nombre → «Persona anonimizada», datos → NULL,
--    c) enmienda APROBADA por otra persona, indicada con SET LOCAL sca.amendment_id.
--    Nunca se eliminan (baja lógica).
CREATE OR REPLACE FUNCTION access_records_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o jsonb;
  n jsonb;
  c text;
  amend text := nullif(current_setting('sca.amendment_id', true), '');
  anon_cols text[] := ARRAY['fullNameSnapshot', 'idNumber', 'notes', 'exitNotes', 'authorizedBy', 'reasonText'];
  amend_cols text[] := ARRAY['entryAt', 'exitAt', 'badgeReturned', 'companySnapshot', 'notes'];
  anon_ok boolean := true;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'access_records: los registros no se eliminan (baja lógica)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF OLD.status NOT IN ('CLOSED', 'DENIED') THEN
    RETURN NEW;
  END IF;
  o := to_jsonb(OLD) - 'updatedAt';
  n := to_jsonb(NEW) - 'updatedAt';
  IF n = o THEN
    RETURN NEW;
  END IF;
  IF OLD."hostConfirmedAt" IS NULL AND (n - 'hostConfirmedAt') = (o - 'hostConfirmedAt') THEN
    RETURN NEW;
  END IF;
  IF (n - anon_cols) = (o - anon_cols) THEN
    FOREACH c IN ARRAY anon_cols LOOP
      IF c = 'fullNameSnapshot' THEN
        anon_ok := anon_ok AND (n->>c = o->>c OR n->>c = 'Persona anonimizada');
      ELSE
        anon_ok := anon_ok AND (n->c = o->c OR n->c = 'null'::jsonb);
      END IF;
    END LOOP;
    IF anon_ok THEN
      RETURN NEW;
    END IF;
  END IF;
  IF amend IS NOT NULL AND (n - amend_cols) = (o - amend_cols) AND EXISTS (
    SELECT 1 FROM record_amendments a
    WHERE a.id = amend AND a."entityType" = 'AccessRecord' AND a."entityId" = NEW.id
      AND a.status = 'APPROVED' AND a."reviewedById" IS NOT NULL AND a."reviewedById" <> a."requestedById"
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'access_records: un registro cerrado no se modifica; usa una enmienda autorizada' USING ERRCODE = 'insufficient_privilege';
END;
$$;
CREATE TRIGGER access_records_guard BEFORE UPDATE OR DELETE ON "access_records" FOR EACH ROW EXECUTE FUNCTION access_records_guard();
CREATE TRIGGER access_records_no_truncate BEFORE TRUNCATE ON "access_records" FOR EACH STATEMENT EXECUTE FUNCTION sca_deny_truncate();

-- 5) Row-Level Security por sitio (segunda capa, D-S10). Sin la variable sca.site_ids
--    (procesos del sistema, roles de alcance organizacional) no restringe; con ella, solo
--    se ven y escriben filas de esos sitios. FORCE aplica también al dueño de las tablas.
CREATE OR REPLACE FUNCTION sca_site_allowed(site text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN coalesce(current_setting('sca.site_ids', true), '') = '' THEN true
    ELSE site = ANY (string_to_array(current_setting('sca.site_ids', true), ','))
  END
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['access_records', 'vehicle_access', 'cargo_access', 'utility_trips', 'alerts', 'visits', 'yard_stays', 'muster_events', 'exception_authorizations']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY site_scope ON %I USING (sca_site_allowed("siteId")) WITH CHECK (sca_site_allowed("siteId"))', t);
  END LOOP;
END $$;

-- 6) Privilegios del rol de la aplicación (si existe; ver prisma/sql/roles.sql).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sca_app') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO sca_app';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sca_app';
    EXECUTE 'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO sca_app';
    EXECUTE 'REVOKE ALL ON "_prisma_migrations" FROM sca_app';
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON "audit_logs", "seals", "inspections", "inspection_items", "exception_authorizations" FROM sca_app';
    EXECUTE 'REVOKE DELETE, TRUNCATE ON "access_records", "record_amendments" FROM sca_app';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sca_readonly') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO sca_readonly';
    EXECUTE 'GRANT SELECT ON ALL TABLES IN SCHEMA public TO sca_readonly';
    EXECUTE 'REVOKE ALL ON "_prisma_migrations", "users", "system_settings" FROM sca_readonly';
  END IF;
END $$;
