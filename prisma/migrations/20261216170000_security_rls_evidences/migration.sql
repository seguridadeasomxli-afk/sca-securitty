-- SEC-030: las evidencias (fotos de identificación y de persona, firmas, sellos, inspección) también
-- quedan aisladas por sitio en la BD (D-S10/D-S30). Con alcance de sitio (`withSiteScope`) una
-- evidencia de otro sitio o sin sitio no se ve ni se puede escribir; sin alcance (trabajos del
-- sistema, retención, ARCO) la política es permisiva como en las demás tablas.
ALTER TABLE "evidences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "evidences" FORCE ROW LEVEL SECURITY;
CREATE POLICY site_scope ON "evidences" USING (sca_site_allowed("siteId")) WITH CHECK (sca_site_allowed("siteId"));
