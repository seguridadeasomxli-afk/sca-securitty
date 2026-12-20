import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle, Building2, Clock, Container, FileWarning, LogIn, Truck, Users } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { DOCUMENT_TYPE, label } from "@/lib/labels";
import { formatSiteTime, siteDayRangeUtc, siteYmd, timeZoneAbbreviation } from "@/lib/time";

export const metadata = { title: "Inicio" };
export const dynamic = "force-dynamic";

type Counts = Map<string, number>;
const toMap = (rows: { siteId: string; _count: { _all: number } }[]): Counts => new Map(rows.map((r) => [r.siteId, r._count._all]));

export default async function HomePage() {
  const user = await requirePagePermission();
  // Oficiales de caseta: directo a su pantalla de operación (tablet)
  if (user.checkpointIds.length > 0 && user.permissions.has("access.entry.create") && !user.permissions.has("catalogs.view")) {
    redirect("/caseta");
  }
  // Embarques: su pantalla es el monitor de embarques
  if (user.permissions.has("shipping.view") && !user.permissions.has("inside.view") && !user.permissions.has("monitor.view")) redirect("/embarques");
  const canSeeOps = ["inside.view", "monitor.view", "analytics.view"].some((p) => user.permissions.has(p as never));
  if (!canSeeOps) redirect(user.permissions.has("visit.preregister") || user.permissions.has("visit.preregister.any") ? "/visitas" : "/perfil");

  const sites = await prisma.site.findMany({
    where: { deletedAt: null, active: true, ...(user.siteIds ? { id: { in: user.siteIds } } : {}) },
    orderBy: { name: "asc" },
    include: { _count: { select: { checkpoints: { where: { deletedAt: null } } } } },
  });
  const siteIds = sites.map((s) => s.id);
  const inSites = { siteId: { in: siteIds } };
  const now = new Date();

  const [people, vehicles, cargo, yard, alerts] = await Promise.all([
    prisma.accessRecord.groupBy({ by: ["siteId"], where: { ...inSites, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null }, _count: { _all: true } }),
    prisma.vehicleAccess.groupBy({ by: ["siteId"], where: { ...inSites, status: "OPEN", deletedAt: null }, _count: { _all: true } }),
    prisma.cargoAccess.groupBy({ by: ["siteId"], where: { ...inSites, status: { in: ["OPEN", "EXIT_BLOCKED"] }, deletedAt: null }, _count: { _all: true } }),
    prisma.yardStay.groupBy({ by: ["siteId"], where: { ...inSites, status: "IN_YARD" }, _count: { _all: true } }),
    prisma.alert.groupBy({ by: ["siteId"], where: { ...inSites, status: { not: "RESOLVED" } }, _count: { _all: true } }),
  ]);
  // Entradas del día: el "día" es el día local de cada sitio (D-005)
  const todayEntries = new Map(
    await Promise.all(
      sites.map(async (s) => {
        const { start, end } = siteDayRangeUtc(siteYmd(now, s.timezone), s.timezone);
        const n = await prisma.accessRecord.count({ where: { siteId: s.id, entryAt: { gte: start, lt: end }, deletedAt: null } });
        return [s.id, n] as const;
      }),
    ),
  );
  const maps = { people: toMap(people), vehicles: toMap(vehicles), cargo: toMap(cargo), yard: toMap(yard), alerts: toMap(alerts) };

  const soon = new Date(now.getTime() + 30 * 86_400_000);
  const [expiringDocs, expiringLicenses] = await Promise.all([
    prisma.document.findMany({
      where: { deletedAt: null, expiresAt: { lte: soon } },
      orderBy: { expiresAt: "asc" },
      take: 8,
      include: { company: { select: { legalName: true } }, person: { select: { fullName: true } } },
    }),
    prisma.driverProfile.count({ where: { licenseExpiresAt: { lte: soon }, person: { deletedAt: null } } }),
  ]);

  return (
    <>
      <PageHeader
        title="Resumen operativo"
        description="Personas y unidades dentro de cada sitio en este momento. Horas en la zona horaria de cada sitio."
      />
      <div className="grid gap-4 xl:grid-cols-2">
        {sites.map((s) => {
          const openAlerts = maps.alerts.get(s.id) ?? 0;
          return (
            <Card key={s.id}>
              <CardHeader className="flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Building2 className="size-5 text-primary" /> {s.name}
                  </CardTitle>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {s._count.checkpoints} casetas · {s.timezone}
                  </p>
                </div>
                <div className="text-right">
                  <p className="flex items-center justify-end gap-1 text-2xl font-bold tabular-nums">
                    <Clock className="size-5 text-muted-foreground" /> {formatSiteTime(now, s.timezone)}
                  </p>
                  <p className="text-xs text-muted-foreground">Hora local ({timeZoneAbbreviation(now, s.timezone)})</p>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Stat icon={<Users />} label="Personas dentro" value={maps.people.get(s.id) ?? 0} />
                  <Stat icon={<Truck />} label="Unidades de carga" value={maps.cargo.get(s.id) ?? 0} />
                  <Stat icon={<Container />} label="Remolques en patio" value={maps.yard.get(s.id) ?? 0} />
                  <Stat icon={<Truck />} label="Vehículos ligeros" value={maps.vehicles.get(s.id) ?? 0} />
                  <Stat icon={<LogIn />} label="Entradas de hoy" value={todayEntries.get(s.id) ?? 0} />
                  <Stat icon={<AlertTriangle />} label="Alertas abiertas" value={openAlerts} tone={openAlerts > 0 ? "warning" : undefined} />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {user.permissions.has("catalogs.view") && (
        <Card className="mt-6">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileWarning className="size-5 text-warning" /> Documentos vencidos o por vencer (30 días)
            </CardTitle>
            <Link href="/catalogos/documentos" className="text-sm font-medium text-primary hover:underline">
              Ver todos
            </Link>
          </CardHeader>
          <CardContent>
            {expiringLicenses > 0 && (
              <p className="mb-3 text-sm">
                <Badge variant="warning">{expiringLicenses}</Badge> licencias federales de choferes vencidas o por vencer.{" "}
                <Link href="/catalogos/choferes" className="text-primary hover:underline">
                  Revisar choferes
                </Link>
              </p>
            )}
            <ul className="divide-y text-sm">
              {expiringDocs.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 py-2">
                  <span>
                    <span className="font-medium">{label(DOCUMENT_TYPE, d.type)}</span> · {d.company?.legalName ?? d.person?.fullName}
                  </span>
                  <Badge variant={d.expiresAt! < now ? "destructive" : "warning"}>
                    {d.expiresAt! < now ? "Vencido" : "Vence"} {d.expiresAt!.toISOString().slice(0, 10).split("-").reverse().join("/")}
                  </Badge>
                </li>
              ))}
              {expiringDocs.length === 0 && <li className="py-2 text-muted-foreground">Sin documentos por vencer.</li>}
            </ul>
          </CardContent>
        </Card>
      )}
    </>
  );
}

function Stat({ icon, label: text, value, tone }: { icon: React.ReactNode; label: string; value: number; tone?: "warning" }) {
  return (
    <div className={`rounded-md border p-3 ${tone === "warning" ? "border-warning/60 bg-warning/10" : ""}`}>
      <div className="flex items-center gap-2 text-muted-foreground [&_svg]:size-4">
        {icon}
        <span className="text-xs">{text}</span>
      </div>
      <p className="mt-1 text-2xl font-bold tabular-nums">{value.toLocaleString("es-MX")}</p>
    </div>
  );
}
