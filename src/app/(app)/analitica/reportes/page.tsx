import Link from "next/link";
import {
  CalendarClock,
  Pause,
  Pencil,
  Play,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { BASE_KEYS } from "@/lib/analytics/filters";
import {
  FREQUENCY_LABEL,
  manageableWhere,
  pickBaseFilters,
  type Frequency,
} from "@/lib/analytics/reports";
import { filterOptions } from "@/lib/analytics/scope";
import { PERSON_TYPE, VEHICLE_CATEGORY } from "@/lib/labels";
import { formatSiteDateTime } from "@/lib/time";
import { MAX_RECIPIENTS } from "@/lib/validation/reports";
import {
  deleteReportAction,
  saveReportAction,
  sendNowAction,
  toggleReportAction,
} from "./actions";

export const metadata = { title: "Reportes programados" };
export const dynamic = "force-dynamic";

const PERIOD_HELP: Record<Frequency, string> = {
  DAILY: "Todos los días, con los datos del día anterior.",
  WEEKLY: "Cada lunes, con la semana anterior (lunes a domingo).",
  MONTHLY: "El día 1 de cada mes, con el mes anterior.",
};

export default async function ReportesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const user = await requirePagePermission("reports.schedule");
  const sp = await searchParams;
  const sites = await prisma.site.findMany({
    where: {
      deletedAt: null,
      ...(user.siteIds ? { id: { in: user.siteIds } } : {}),
    },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const [reports, options] = await Promise.all([
    prisma.scheduledReport.findMany({
      where: manageableWhere(user),
      include: { createdBy: { select: { name: true } } },
      orderBy: [{ active: "desc" }, { name: "asc" }],
    }),
    filterOptions(sites.map((s) => s.id)),
  ]);

  const editing = sp.editar
    ? reports.find((r) => r.id === sp.editar)
    : undefined;
  // "Programar envío" desde el dashboard trae sus filtros en la URL
  const showForm = !!editing || sp.nuevo === "1";
  const initial = editing
    ? pickBaseFilters(editing.filters as Record<string, unknown>)
    : pickBaseFilters(sp);

  const names: Record<string, Record<string, string>> = {
    sitio: Object.fromEntries(sites.map((s) => [s.id, s.name])),
    caseta: Object.fromEntries(options.checkpoints.map((c) => [c.id, c.name])),
    empresa: Object.fromEntries(options.companies.map((c) => [c.id, c.name])),
    operacion: Object.fromEntries(
      options.operations.map((o) => [o.id, o.name]),
    ),
    tipo: PERSON_TYPE,
    vehiculo: VEHICLE_CATEGORY,
  };
  const filterText = (raw: unknown) => {
    const f = pickBaseFilters((raw ?? {}) as Record<string, unknown>);
    const parts = BASE_KEYS.flatMap((k) => {
      const v = f[k];
      return v ? [names[k]?.[v] ?? v] : [];
    });
    return parts.length ? parts.join(" · ") : "Todos los sitios a mi alcance";
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Reportes programados"
        description="Envío automático por correo del dashboard de analítica (Excel o PDF) con el periodo anterior completo."
        actions={
          !showForm && (
            <Link
              href="/analitica/reportes?nuevo=1"
              className={buttonVariants()}
              data-testid="new-report"
            >
              <Plus /> Nuevo reporte
            </Link>
          )
        }
      />
      {sp.ok && <Alert variant="success">{sp.ok}</Alert>}
      {sp.error && <Alert variant="destructive">{sp.error}</Alert>}

      {showForm && (
        <Card className="p-5">
          <h2 className="mb-4 text-lg font-semibold">
            {editing ? "Editar reporte" : "Nuevo reporte"}
          </h2>
          <form
            action={saveReportAction}
            className="space-y-4"
            data-testid="report-form"
          >
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <div className="grid gap-4 md:grid-cols-4">
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="name">Nombre</Label>
                <Input
                  id="name"
                  name="name"
                  required
                  minLength={3}
                  maxLength={120}
                  defaultValue={editing?.name ?? ""}
                  placeholder="Resumen diario Mexicali"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="frequency">Frecuencia</Label>
                <NativeSelect
                  id="frequency"
                  name="frequency"
                  defaultValue={editing?.frequency ?? "DAILY"}
                >
                  {(Object.keys(FREQUENCY_LABEL) as Frequency[]).map((f) => (
                    <option key={f} value={f}>
                      {FREQUENCY_LABEL[f]} — {PERIOD_HELP[f]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="hour">Hora de envío</Label>
                  <NativeSelect
                    id="hour"
                    name="hour"
                    defaultValue={String(editing?.hour ?? 7)}
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, "0")}:00
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="format">Formato</Label>
                  <NativeSelect
                    id="format"
                    name="format"
                    defaultValue={editing?.format ?? "pdf"}
                  >
                    <option value="pdf">PDF</option>
                    <option value="xlsx">Excel</option>
                  </NativeSelect>
                </div>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="recipients">Destinatarios</Label>
              <Textarea
                id="recipients"
                name="recipients"
                rows={2}
                required
                defaultValue={editing?.recipients.join(", ") ?? ""}
                placeholder="seguridad@empresa.mx, gerente@empresa.mx"
              />
              <p className="text-xs text-muted-foreground">
                Separados por coma o uno por renglón (máximo {MAX_RECIPIENTS}).
                El adjunto contiene datos personales: envíalo solo a personal
                autorizado.
              </p>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">
                Filtros del reporte
              </legend>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <NativeSelect
                  name="sitio"
                  defaultValue={initial.sitio ?? ""}
                  aria-label="Sitio"
                >
                  <option value="">Todos mis sitios</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
                <NativeSelect
                  name="caseta"
                  defaultValue={initial.caseta ?? ""}
                  aria-label="Caseta"
                >
                  <option value="">Todas las casetas</option>
                  {options.checkpoints.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
                <NativeSelect
                  name="turno"
                  defaultValue={initial.turno ?? ""}
                  aria-label="Turno"
                >
                  <option value="">Todos los turnos</option>
                  {options.shifts.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </NativeSelect>
                <NativeSelect
                  name="tipo"
                  defaultValue={initial.tipo ?? ""}
                  aria-label="Tipo de persona"
                >
                  <option value="">Todo tipo de persona</option>
                  {Object.entries(PERSON_TYPE).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </NativeSelect>
                <NativeSelect
                  name="vehiculo"
                  defaultValue={initial.vehiculo ?? ""}
                  aria-label="Tipo de vehículo"
                >
                  <option value="">Todo tipo de vehículo</option>
                  {Object.entries(VEHICLE_CATEGORY)
                    .filter(([k]) => k !== "TRACTOR")
                    .map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                </NativeSelect>
                <NativeSelect
                  name="empresa"
                  defaultValue={initial.empresa ?? ""}
                  aria-label="Empresa"
                  className="lg:col-span-2"
                >
                  <option value="">Todas las empresas</option>
                  {options.companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
                <NativeSelect
                  name="operacion"
                  defaultValue={initial.operacion ?? ""}
                  aria-label="Operación"
                >
                  <option value="">Toda operación</option>
                  {options.operations.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <p className="text-xs text-muted-foreground">
                La hora de envío es la del sitio elegido (o del primero de tus
                sitios). El reporte se genera con los permisos y sitios vigentes
                de quien lo creó.
              </p>
            </fieldset>
            <div className="flex gap-2">
              <Button type="submit">
                <CalendarClock /> {editing ? "Guardar cambios" : "Programar"}
              </Button>
              <Link
                href="/analitica/reportes"
                className={buttonVariants({ variant: "outline" })}
              >
                Cancelar
              </Link>
            </div>
          </form>
        </Card>
      )}

      {reports.length === 0 && !showForm ? (
        <Card className="p-8 text-center text-muted-foreground">
          No hay reportes programados. Crea uno o usa «Programar envío» desde el
          dashboard de analítica.
        </Card>
      ) : (
        <div className="grid gap-3" data-testid="reports">
          {reports.map((r) => (
            <Card
              key={r.id}
              className="flex flex-wrap items-start justify-between gap-3 p-4"
              data-testid="report-row"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{r.name}</span>
                  <Badge variant="secondary">
                    {FREQUENCY_LABEL[r.frequency]}
                  </Badge>
                  <Badge variant="outline">
                    {r.format === "pdf" ? "PDF" : "Excel"}
                  </Badge>
                  {!r.active && <Badge variant="warning">Pausado</Badge>}
                  {r.lastStatus === "ERROR" && (
                    <Badge variant="destructive">Último envío con error</Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  {String(r.hour).padStart(2, "0")}:00 ({r.timezone}) ·{" "}
                  {filterText(r.filters)}
                </p>
                <p className="text-sm text-muted-foreground">
                  Para: {r.recipients.join(", ")}
                </p>
                <p className="text-xs text-muted-foreground">
                  Creado por {r.createdBy.name}
                  {r.active && r.nextRunAt && (
                    <>
                      {" "}
                      · Próximo envío:{" "}
                      {formatSiteDateTime(r.nextRunAt, r.timezone)}
                    </>
                  )}
                  {r.lastRunAt && (
                    <>
                      {" "}
                      · Último: {formatSiteDateTime(
                        r.lastRunAt,
                        r.timezone,
                      )}{" "}
                      {r.lastStatus === "OK" ? "✓" : ""}
                    </>
                  )}
                </p>
                {r.lastStatus === "ERROR" && r.lastError && (
                  <p className="text-xs text-destructive">{r.lastError}</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <form action={sendNowAction}>
                  <input type="hidden" name="id" value={r.id} />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    data-testid="send-now"
                  >
                    <Send /> Enviar ahora
                  </Button>
                </form>
                <Link
                  href={`/analitica/reportes?editar=${r.id}`}
                  className={buttonVariants({ size: "sm", variant: "outline" })}
                >
                  <Pencil /> Editar
                </Link>
                <form action={toggleReportAction}>
                  <input type="hidden" name="id" value={r.id} />
                  <Button type="submit" size="sm" variant="outline">
                    {r.active ? (
                      <>
                        <Pause /> Pausar
                      </>
                    ) : (
                      <>
                        <Play /> Reactivar
                      </>
                    )}
                  </Button>
                </form>
                <form action={deleteReportAction}>
                  <input type="hidden" name="id" value={r.id} />
                  <Button
                    type="submit"
                    size="sm"
                    variant="ghost"
                    aria-label={`Eliminar ${r.name}`}
                    title="Eliminar"
                  >
                    <Trash2 />
                  </Button>
                </form>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
