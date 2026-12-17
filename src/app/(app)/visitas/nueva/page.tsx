import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { siteYmd } from "@/lib/time";
import { VisitForm } from "./visit-form";

export const metadata = { title: "Nueva cita" };

export default async function NuevaVisitaPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const any = user.permissions.has("visit.preregister.any");
  if (!any && !user.permissions.has("visit.preregister")) redirect("/sin-acceso");

  const me = await prisma.user.findUnique({ where: { id: user.id }, include: { employee: true } });
  const siteWhere = user.siteIds === null ? {} : { id: { in: any ? user.siteIds : [me?.employee?.siteId ?? "", ...user.siteIds] } };
  const [sites, companies, reasons, hosts] = await Promise.all([
    prisma.site.findMany({ where: { deletedAt: null, active: true, ...siteWhere }, orderBy: { name: "asc" } }),
    prisma.company.findMany({ where: { deletedAt: null, status: "ACTIVE" }, select: { id: true, legalName: true }, orderBy: { legalName: "asc" } }),
    prisma.visitReason.findMany({ where: { active: true, ...(user.siteIds ? { OR: [{ siteId: null }, { siteId: { in: user.siteIds } }] } : {}) }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    any
      ? prisma.employee.findMany({
          where: { deletedAt: null, status: "ACTIVE", ...(user.siteIds ? { siteId: { in: user.siteIds } } : {}) },
          select: { id: true, fullName: true, siteId: true },
          orderBy: { fullName: "asc" },
        })
      : null,
  ]);
  const site = sites.find((s) => s.id === me?.employee?.siteId) ?? sites[0];
  if (!site) redirect("/visitas");
  const now = new Date();
  return (
    <>
      <PageHeader title="Nueva cita" description={any ? "Pre-registro a nombre de cualquier anfitrión de tus sitios." : `Visita a tu nombre: ${me?.employee?.fullName ?? user.name}.`} />
      <Card className="p-6">
        <VisitForm
          sites={sites.map((s) => ({ id: s.id, name: s.name }))}
          hosts={hosts?.map((h) => ({ id: h.id, name: h.fullName, siteId: h.siteId })) ?? null}
          companies={companies}
          reasons={reasons.map((r) => ({ id: r.id, name: r.name }))}
          defaults={{ siteId: site.id, date: siteYmd(now, site.timezone), start: "09:00", end: "11:00" }}
        />
      </Card>
    </>
  );
}
