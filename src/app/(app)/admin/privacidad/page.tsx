import { Download, EraserIcon, Play, Search } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { PERSON_TYPE } from "@/lib/labels";
import { getSettings } from "@/lib/settings";
import { DEFAULT_TIMEZONE, formatSiteDateTime } from "@/lib/time";
import { anonymizeAction, runRetentionAction } from "./actions";
import { maskTail } from "@/lib/mask";

export const metadata = { title: "Privacidad (ARCO)" };
export const dynamic = "force-dynamic";

export default async function PrivacidadPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  await requirePagePermission("privacy.manage");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 80);
  const [settings, lastRun, persons] = await Promise.all([
    getSettings(),
    prisma.auditLog.findFirst({ where: { entityType: "Retention", action: "PURGE" }, orderBy: { at: "desc" } }),
    q.length >= 3
      ? prisma.person.findMany({
          where: { OR: [{ fullName: { contains: q, mode: "insensitive" } }, { idNumber: { contains: q, mode: "insensitive" } }] },
          include: {
            company: { select: { legalName: true } },
            _count: { select: { accessRecords: true } },
            accessRecords: { orderBy: { entryAt: "desc" }, take: 1, select: { entryAt: true, status: true } },
            restricted: { where: { deletedAt: null }, select: { id: true } },
          },
          orderBy: { fullName: "asc" },
          take: 30,
        })
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-4">
      <PageHeader title="Privacidad y datos personales" description="LFPDPPP: política de retención automática y solicitudes ARCO de visitantes, contratistas, proveedores y choferes." />
      {sp.ok && <Alert variant="success">{sp.ok}</Alert>}
      {sp.error && <Alert variant="destructive">{sp.error}</Alert>}

      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">Retención automática</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Fotos de identificación de externos: se purgan a los {String(settings["retention.visitorIdPhotoDays"])} días (0 = nunca).</li>
          <li>Fotografías de visitantes ocasionales: a los {String(settings["retention.visitorPhotoDays"])} días.</li>
          <li>Registros de acceso: se anonimizan a los {String(settings["retention.accessRecordYears"])} años (se conservan fechas, sitio y empresa para estadística).</li>
        </ul>
        <p className="text-sm">
          Se aplica cada hora.{" "}
          {lastRun ? `Última purga con cambios: ${formatSiteDateTime(lastRun.at, DEFAULT_TIMEZONE)}.` : "Aún no ha habido purgas con cambios."} Los plazos se cambian en
          Configuración.
        </p>
        <form action={runRetentionAction}>
          <Button type="submit" variant="outline">
            <Play /> Aplicar retención ahora
          </Button>
        </form>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">Solicitudes ARCO</h2>
        <form className="flex gap-2" action="/admin/privacidad">
          <Input name="q" defaultValue={q} placeholder="Nombre (parcial) o número de identificación completo" aria-label="Buscar titular" />
          <Button type="submit">
            <Search /> Buscar
          </Button>
        </form>
        {q.length >= 3 && persons.length === 0 && <p className="text-sm text-muted-foreground">Sin resultados.</p>}
        <div className="space-y-3" data-testid="persons">
          {persons.map((p) => (
            <div key={p.id} className="space-y-3 rounded-lg border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">
                    {p.fullName} {p.anonymizedAt && <Badge variant="secondary">Anonimizada</Badge>} {p.restricted.length > 0 && <Badge variant="destructive">Lista restringida</Badge>}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {PERSON_TYPE[p.type] ?? p.type} · {p.company?.legalName ?? "Sin empresa"} · {p.idNumber ? maskTail(p.idNumber) : "sin identificación"} · {p._count.accessRecords} acceso(s)
                    {p.accessRecords[0] && ` · último ${formatSiteDateTime(p.accessRecords[0].entryAt, DEFAULT_TIMEZONE)}`}
                  </p>
                </div>
                <a href={`/api/privacidad/${p.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <Download /> Exportar datos (acceso)
                </a>
              </div>
              {!p.anonymizedAt && (
                <details>
                  <summary className="cursor-pointer text-sm font-medium text-destructive">Anonimizar (cancelación / oposición)</summary>
                  <form action={anonymizeAction} className="mt-3 space-y-2">
                    <input type="hidden" name="id" value={p.id} />
                    <input type="hidden" name="q" value={q} />
                    <Input name="reason" required minLength={10} maxLength={500} placeholder="Folio y motivo de la solicitud" aria-label="Motivo" />
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="confirm" className="size-4" /> Entiendo que es irreversible: se borran nombre, identificación, fotos y firmas.
                    </label>
                    <Button type="submit" variant="destructive" size="sm">
                      <EraserIcon /> Anonimizar
                    </Button>
                  </form>
                </details>
              )}
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          No se anonimiza a personas dentro del sitio ni en la lista restringida vigente. La bitácora de auditoría es inmutable y conserva el historial por obligación
          legal. Empleados: sus datos se administran en el catálogo de empleados.
        </p>
      </Card>
    </div>
  );
}
