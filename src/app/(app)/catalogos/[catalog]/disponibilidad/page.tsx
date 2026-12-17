import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/select";
import { can, requirePagePermission } from "@/lib/auth/session";
import { getCatalog } from "@/lib/catalogs/definitions";
import { VALUE_CATALOGS, allowedIds, isValueCatalog } from "@/lib/catalogs/values";
import { prisma } from "@/lib/db";
import { RestrictionForm } from "./restriction-form";

export const metadata = { title: "Disponibilidad por caseta" };
export const dynamic = "force-dynamic";

type Finder = { findMany(args: object): Promise<{ id: string; name: string; active: boolean; siteId: string | null }[]> };

export default async function AvailabilityPage({ params, searchParams }: { params: Promise<{ catalog: string }>; searchParams: Promise<{ objetivo?: string }> }) {
  const { catalog } = await params;
  const def = getCatalog(catalog);
  if (!def || !isValueCatalog(catalog)) notFound();
  const user = await requirePagePermission("config.view");
  const sp = await searchParams;
  const siteWhere = user.siteIds ? { id: { in: user.siteIds } } : {};
  const [sites, cps] = await Promise.all([
    prisma.site.findMany({ where: { deletedAt: null, ...siteWhere }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
    prisma.checkpoint.findMany({ where: { deletedAt: null, site: { deletedAt: null, ...siteWhere } }, select: { id: true, name: true, siteId: true, site: { select: { code: true } } }, orderBy: [{ site: { name: "asc" } }, { name: "asc" }] }),
  ]);
  const targets = [
    ...sites.map((s) => ({ key: `SITE:${s.id}`, level: "SITE" as const, id: s.id, siteId: s.id, label: `Sitio · ${s.name} (${s.code})` })),
    ...cps.map((c) => ({ key: `CHECKPOINT:${c.id}`, level: "CHECKPOINT" as const, id: c.id, siteId: c.siteId, label: `Caseta · ${c.site.code} · ${c.name}` })),
  ];
  const chosen = targets.find((t) => t.key === sp.objetivo) ?? targets[0];
  if (!chosen) notFound();
  const d = (prisma as unknown as Record<string, Finder>)[VALUE_CATALOGS[catalog]]!;
  const values = await d.findMany({ where: { active: true, OR: [{ siteId: null }, { siteId: chosen.siteId }] }, select: { id: true, name: true, active: true, siteId: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const own = await prisma.catalogRestriction.findUnique({ where: { catalogKey_level_targetId: { catalogKey: catalog, level: chosen.level, targetId: chosen.id } } });
  // Lo que el sitio permite (para una caseta): no se puede ampliar abajo
  const parent = chosen.level === "CHECKPOINT" ? await allowedIds(catalog, { siteId: chosen.siteId }) : null;
  return (
    <>
      <PageHeader
        title={`${def.title}: disponibilidad`}
        description="Elige qué valores ofrece cada sitio o caseta. La caseta solo puede ofrecer lo que su sitio permite. Sin restricción se ofrecen todos los valores activos."
        actions={
          <Link href={`/catalogos/${catalog}`} className={buttonVariants({ variant: "outline" })}>
            Volver al catálogo
          </Link>
        }
      />
      <Card className="mb-4 p-4">
        <form className="flex flex-wrap items-end gap-2">
          <label className="min-w-72 flex-1 space-y-1 text-sm">
            <span className="font-medium">Sitio o caseta</span>
            <NativeSelect name="objetivo" defaultValue={chosen.key} aria-label="Sitio o caseta">
              {targets.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.label}
                </option>
              ))}
            </NativeSelect>
          </label>
          <button className={buttonVariants({ variant: "secondary" })}>Ver</button>
        </form>
      </Card>
      <RestrictionForm
        key={chosen.key}
        catalogKey={catalog}
        level={chosen.level}
        targetId={chosen.id}
        values={values.map((v) => ({ id: v.id, name: v.name, blockedByParent: !!parent && !parent.has(v.id) }))}
        allowed={own?.allowedIds ?? null}
        canManage={can(user, "config.manage")}
      />
    </>
  );
}
