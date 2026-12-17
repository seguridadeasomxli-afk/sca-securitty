import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { can, requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { configTargets } from "@/lib/modules/admin";
import { ENTITIES, listDefinitions } from "@/lib/custom-fields/admin";
import { ENTITY_LABEL } from "@/lib/custom-fields/rules";
import { FIELD_TYPE_LABEL } from "@/lib/custom-catalogs/schema";
import { cn } from "@/lib/utils";
import { BindingForm, DefinitionForm } from "./editor";

export const metadata = { title: "Campos personalizados" };
export const dynamic = "force-dynamic";

const APPLIES: Record<string, { value: string; label: string }[]> = {
  ACCESS_RECORD: [
    { value: "VISITOR", label: "Visitante" },
    { value: "CONTRACTOR", label: "Contratista" },
    { value: "SUPPLIER", label: "Proveedor" },
  ],
  CARGO_ACCESS: [
    { value: "LOAD", label: "Carga" },
    { value: "UNLOAD", label: "Descarga" },
    { value: "DROP", label: "Dejar remolque" },
    { value: "HOOK", label: "Enganchar remolque" },
    { value: "DELIVERY", label: "Entrega" },
  ],
  VEHICLE_ACCESS: [
    { value: "EMPLOYEE", label: "Empleado" },
    { value: "VISITOR", label: "Visitante" },
    { value: "SUPPLIER", label: "Proveedor" },
    { value: "CONTRACTOR", label: "Contratista" },
  ],
  UTILITY_TRIP: [],
};
const LEVEL = { ORGANIZATION: "Organización", SITE: "Sitio", CHECKPOINT: "Caseta" } as const;

export default async function CustomFieldsPage({ searchParams }: { searchParams: Promise<{ entidad?: string }> }) {
  const user = await requirePagePermission("config.view");
  const sp = await searchParams;
  const entity = (ENTITIES as readonly string[]).includes(sp.entidad ?? "") ? (sp.entidad as (typeof ENTITIES)[number]) : "ACCESS_RECORD";
  const build = can(user, "config.build");
  const manage = can(user, "config.manage");
  const [defs, targets, catalogs] = await Promise.all([
    listDefinitions(entity),
    configTargets(user),
    prisma.customCatalog.findMany({ where: { active: true }, select: { key: true, name: true }, orderBy: { name: "asc" } }),
  ]);
  const places = targets.filter((t) => t.level === "ORGANIZATION" || t.level === "SITE" || t.level === "CHECKPOINT");
  const label = new Map(places.map((t) => [`${t.level}:${t.id}`, t.label]));
  const visibleSites = user.siteIds ? new Set(user.siteIds) : null;
  return (
    <>
      <PageHeader
        title="Campos personalizados"
        description="Agrega datos a los formularios de registro sin programar (p. ej. «Orden de compra» en proveedores). Se piden solo donde estén activos; lo desactivado en un nivel superior no se reactiva abajo."
      />
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        {ENTITIES.map((e) => (
          <Link key={e} href={`?entidad=${e}`} role="tab" aria-selected={e === entity} className={cn("rounded-md border px-3 py-1.5 text-sm", e === entity ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}>
            {ENTITY_LABEL[e]}
          </Link>
        ))}
      </div>
      <Card className="mb-6">
        <Table data-testid="custom-field-list">
          <TableHeader>
            <TableRow>
              <TableHead>Campo</TableHead>
              <TableHead>Tipo</TableHead>
              <TableHead>Aplica a</TableHead>
              <TableHead>Dónde se pide</TableHead>
              <TableHead>Versión</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {defs.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground">
                  Sin campos personalizados en este formulario.
                </TableCell>
              </TableRow>
            )}
            {defs.map((d) => (
              <TableRow key={d.id}>
                <TableCell>
                  <div className="font-medium">{d.label}</div>
                  <div className="text-xs text-muted-foreground">
                    {d.key}
                    {d.personalData && <Badge variant="warning" className="ml-1">Dato personal (cifrado)</Badge>}
                    {!d.active && <Badge variant="destructive" className="ml-1">Baja</Badge>}
                  </div>
                </TableCell>
                <TableCell>{FIELD_TYPE_LABEL[d.type]}</TableCell>
                <TableCell className="text-sm">{d.appliesTo.length ? d.appliesTo.map((a) => APPLIES[entity]?.find((x) => x.value === a)?.label ?? a).join(", ") : "Todos"}</TableCell>
                <TableCell className="text-sm">
                  {d.bindings.filter((b) => !b.siteId || !visibleSites || visibleSites.has(b.siteId)).length === 0
                    ? "No se pide"
                    : d.bindings
                        .filter((b) => !b.siteId || !visibleSites || visibleSites.has(b.siteId))
                        .map((b) => (
                          <div key={b.id}>
                            {LEVEL[b.level as keyof typeof LEVEL]}: {label.get(`${b.level}:${b.targetId}`) ?? "—"} ·{" "}
                            <span className={b.state === "ACTIVE" ? "text-emerald-700" : "text-destructive"}>{b.state === "ACTIVE" ? (b.required ? "Obligatorio" : "Opcional") : "Inactivo"}</span>
                          </div>
                        ))}
                </TableCell>
                <TableCell>v{d.version}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <div className="grid gap-6 lg:grid-cols-2">
        {build && (
          <Card className="p-4">
            <h2 className="mb-3 font-semibold">Definir campo</h2>
            <DefinitionForm
              entity={entity}
              defs={defs.map((d) => ({ id: d.id, key: d.key, label: d.label, type: d.type, listCatalogKey: d.listCatalogKey, personalData: d.personalData, appliesTo: d.appliesTo, help: d.help, active: d.active, validation: (d.validation as Record<string, unknown> | null) ?? null }))}
              catalogs={catalogs}
              applies={APPLIES[entity] ?? []}
            />
          </Card>
        )}
        {manage && (
          <Card className="p-4">
            <h2 className="mb-3 font-semibold">Dónde se pide</h2>
            <BindingForm defs={defs.filter((d) => d.active).map((d) => ({ id: d.id, label: d.label }))} places={places.map((p) => ({ level: p.level as "ORGANIZATION" | "SITE" | "CHECKPOINT", id: p.id, label: `${LEVEL[p.level as keyof typeof LEVEL]}: ${p.label}` }))} />
          </Card>
        )}
      </div>
    </>
  );
}
