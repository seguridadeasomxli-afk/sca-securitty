import Link from "next/link";
import { FileSpreadsheet, FileText, History, LayoutTemplate, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/select";
import { can, requirePagePermission } from "@/lib/auth/session";
import { assertCanView, configTargets, LEVEL_NAME, moduleMatrix, orgWide } from "@/lib/modules/admin";
import { prisma } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import type { ConfigLevel } from "@/lib/modules/resolve";
import { ModuleMatrix } from "./module-matrix";
import { BulkPanel } from "./bulk-panel";
import { toMatrixView } from "./view";

export const metadata = { title: "Módulos y acciones" };
export const dynamic = "force-dynamic";

export default async function ModulesPage({ searchParams }: { searchParams: Promise<{ objetivo?: string; vista?: string }> }) {
  const user = await requirePagePermission("config.view");
  const sp = await searchParams;
  const targets = await configTargets(user);
  const chosen = targets.find((t) => `${t.level}:${t.id}` === sp.objetivo) ?? targets.find((t) => t.level === (orgWide(user) ? "ORGANIZATION" : "SITE")) ?? targets[0];
  if (!chosen) return <Alert variant="warning">No tienes sitios asignados.</Alert>;
  await assertCanView(user, chosen.level, chosen.id);
  const sites = targets.filter((t) => t.level === "SITE");
  const needsPreview = !["SITE", "CHECKPOINT"].includes(chosen.level);
  const previewSiteId = needsPreview ? (sites.find((s) => s.id === sp.vista)?.id ?? sites[0]?.id ?? null) : null;
  const rows = (await moduleMatrix(chosen.level, chosen.id, { previewSiteId })).map(toMatrixView);
  const canManage = can(user, "config.manage") && (orgWide(user) || ["SITE", "CHECKPOINT"].includes(chosen.level));
  const [templates, settings, pending] = await Promise.all([
    prisma.configTemplate.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    getSettings(),
    prisma.configChangeRequest.count({ where: { status: "PENDING", ...(user.siteIds ? { siteId: { in: user.siteIds } } : {}) } }),
  ]);
  const levels = [...new Set(targets.map((t) => t.level))] as ConfigLevel[];

  return (
    <>
      <PageHeader
        title="Módulos y acciones"
        description="Activa o desactiva funciones por organización, sitio, caseta, rol o usuario sin cambiar código. Un nivel inferior nunca reactiva lo que apagó uno superior."
        actions={
          <>
            <Link href="/admin/modulos/historial" className={buttonVariants({ variant: "outline" })}>
              <History /> Historial
            </Link>
            <Link href="/admin/modulos/plantillas" className={buttonVariants({ variant: "outline" })}>
              <LayoutTemplate /> Plantillas
            </Link>
            <Link href="/admin/modulos/aprobaciones" className={buttonVariants({ variant: "outline" })}>
              <ShieldCheck /> Aprobaciones{pending ? ` (${pending})` : ""}
            </Link>
            <a href="/api/configuracion/reporte?formato=xlsx" className={buttonVariants({ variant: "outline" })}>
              <FileSpreadsheet /> Excel
            </a>
            <a href="/api/configuracion/reporte?formato=pdf" className={buttonVariants({ variant: "outline" })}>
              <FileText /> PDF
            </a>
          </>
        }
      />
      {settings["config.dualApproval"] === ("si" as string) && (
        <Alert variant="warning" className="mb-4">
          Doble aprobación activa: desactivar un módulo queda pendiente hasta que otra persona lo apruebe.
        </Alert>
      )}
      <Card className="mb-4 p-4">
        <form className="flex flex-wrap items-end gap-3">
          <label className="min-w-72 flex-1 space-y-1 text-sm">
            <span className="font-medium">Configurar</span>
            <NativeSelect name="objetivo" defaultValue={`${chosen.level}:${chosen.id}`} aria-label="Objetivo">
              {levels.map((lv) => (
                <optgroup key={lv} label={LEVEL_NAME[lv]}>
                  {targets
                    .filter((t) => t.level === lv)
                    .map((t) => (
                      <option key={`${t.level}:${t.id}`} value={`${t.level}:${t.id}`}>
                        {t.label}
                      </option>
                    ))}
                </optgroup>
              ))}
            </NativeSelect>
          </label>
          {needsPreview && sites.length > 0 && (
            <label className="space-y-1 text-sm">
              <span className="font-medium">Vista previa en el sitio</span>
              <NativeSelect name="vista" defaultValue={previewSiteId ?? ""}>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          <Button type="submit" variant="secondary">
            Ver
          </Button>
        </form>
        <p className="mt-2 text-xs text-muted-foreground">
          Nivel: <strong>{LEVEL_NAME[chosen.level]}</strong> · {chosen.label}
          {chosen.level === "ROLE" && " · el rol solo restringe (Inactivo o Heredado)"}
          {chosen.level === "USER" && " · el usuario solo puede reactivar lo que su rol restringió"}
        </p>
      </Card>
      <ModuleMatrix key={`${chosen.level}:${chosen.id}:${previewSiteId}`} level={chosen.level} targetId={chosen.id} previewSiteId={previewSiteId} rows={rows} canManage={canManage} />
      {can(user, "config.manage") && (
        <BulkPanel
          templates={templates.map((t) => ({ id: t.id, label: t.name }))}
          checkpoints={targets.filter((t) => t.level === "CHECKPOINT").map((t) => ({ id: t.id, label: t.label }))}
          sites={sites.map((t) => ({ id: t.id, label: t.label }))}
        />
      )}
    </>
  );
}
