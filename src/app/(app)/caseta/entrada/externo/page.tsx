import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { requirePagePermission } from "@/lib/auth/session";
import { entryFormOptions, findVisitById } from "@/lib/access/queries";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { formatSiteTime } from "@/lib/time";
import { latestEvidenceUrls } from "@/lib/storage";
import { ModuleOff } from "@/components/caseta/module-off";
import { casetaContext } from "../../config";
import { customFieldsForForm } from "@/lib/custom-fields/service";
import { ExternalEntryForm, type Prefill } from "./external-entry-form";

export const dynamic = "force-dynamic";

const TYPES = new Set(["VISITOR", "CONTRACTOR", "SUPPLIER"]);

export default async function ExternalEntryPage({ searchParams }: { searchParams: Promise<{ tipo?: string; cita?: string; persona?: string }> }) {
  const user = await requirePagePermission("access.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  const sp = await searchParams;
  const types = (["VISITOR", "CONTRACTOR", "SUPPLIER"] as const).filter((t) => cfg.on(`pedestrian.entry.${t.toLowerCase()}`));
  const asked = TYPES.has(sp.tipo ?? "") ? sp.tipo! : sp.cita ? "VISITOR" : null;
  if (types.length === 0 || (asked && !types.includes(asked as (typeof types)[number]))) {
    const key = `pedestrian.entry.${(asked ?? "VISITOR").toLowerCase()}`;
    return <ModuleOff title="Entrada no disponible" reason={cfg.reason(key)} back="/caseta/entrada" />;
  }
  if (sp.cita && !cfg.on("visits.qr")) return <ModuleOff title="Registro por cita no disponible" reason={cfg.reason("visits.qr")} back="/caseta/entrada" />;
  const site = checkpoint.site;
  const [options, settings, customFields] = await Promise.all([entryFormOptions(site.id, checkpoint.id), getSettings(), customFieldsForForm("ACCESS_RECORD", { siteId: site.id, checkpointId: checkpoint.id })]);

  const prefill: Prefill = { personType: TYPES.has(sp.tipo ?? "") ? (sp.tipo as Prefill["personType"]) : undefined };
  let visitError: string | null = null;
  if (sp.cita) {
    const v = await findVisitById(site.id, sp.cita);
    if ("error" in v) visitError = v.error;
    else {
      Object.assign(prefill, {
        personType: "VISITOR",
        visitId: v.visitId,
        visitLabel: `${v.visitorName} con ${v.hostName}, ${formatSiteTime(v.scheduledStart, site.timezone)}–${formatSiteTime(v.scheduledEnd, site.timezone)}`,
        fullName: v.visitorName,
        companyId: v.companyId,
        companyName: v.companyName,
        hostEmployeeId: v.hostEmployeeId,
        reasonId: v.reasonId,
        personId: v.personId ?? undefined,
        idTypeId: v.idTypeId ?? undefined,
        idNumber: v.idNumber ?? undefined,
      } satisfies Prefill);
    }
  } else if (sp.persona) {
    const p = await prisma.person.findFirst({ where: { id: sp.persona, deletedAt: null, anonymizedAt: null }, include: { company: true } });
    if (p && TYPES.has(p.type)) {
      const last = await prisma.accessRecord.findFirst({ where: { personId: p.id }, orderBy: { entryAt: "desc" } });
      const photos = last ? await latestEvidenceUrls("AccessRecord", [last.id]) : null;
      Object.assign(prefill, {
        personType: p.type as Prefill["personType"],
        personId: p.id,
        fullName: p.fullName,
        idTypeId: p.idTypeId ?? undefined,
        idNumber: p.idNumber ?? undefined,
        companyId: p.companyId,
        companyName: p.company?.legalName,
        hostEmployeeId: last?.hostEmployeeId ?? undefined,
        reasonId: last?.reasonId,
        previousPhotoUrl: last ? (photos?.get(last.id)?.PERSON_PHOTO ?? null) : null,
      } satisfies Prefill);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta/entrada" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Atrás
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Registro de entrada</h1>
          <p className="text-sm text-muted-foreground">
            {checkpoint.name} · {site.name}. La fecha y hora se registran automáticamente.
          </p>
        </div>
      </div>
      {visitError && <Alert variant="destructive" className="text-base font-semibold">{visitError}</Alert>}
      <ExternalEntryForm
        checkpointId={checkpoint.id}
        siteName={site.name}
        options={options}
        prefill={prefill}
        privacyNotice={String(settings["privacy.noticeText"])}
        types={[...types]}
        badgesOn={cfg.on("badges.assign")}
        customFields={customFields}
      />
    </div>
  );
}
