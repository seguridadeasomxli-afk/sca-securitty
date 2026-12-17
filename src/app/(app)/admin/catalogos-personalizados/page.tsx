import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { can, requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getCustomCatalog, listCustomCatalogs, listCustomValues } from "@/lib/custom-catalogs/service";
import { FIELD_TYPE_LABEL } from "@/lib/custom-catalogs/schema";
import { cn } from "@/lib/utils";
import { CatalogForm, FieldEditor, ValuesPanel } from "./builder";

export const metadata = { title: "Catálogos personalizados" };
export const dynamic = "force-dynamic";

export default async function CustomCatalogsPage({ searchParams }: { searchParams: Promise<{ catalogo?: string }> }) {
  const user = await requirePagePermission("config.view");
  const sp = await searchParams;
  const catalogs = await listCustomCatalogs();
  const build = can(user, "config.build");
  const manage = can(user, "config.manage");
  const current = sp.catalogo && /^[a-z][a-z0-9_]{1,39}$/.test(sp.catalogo) ? await getCustomCatalog(sp.catalogo) : null;
  const [values, parentValues, sites] = current
    ? await Promise.all([
        listCustomValues(user, current.id),
        current.parentCatalogId ? listCustomValues(user, current.parentCatalogId) : Promise.resolve([]),
        prisma.site.findMany({ where: { deletedAt: null, ...(user.siteIds ? { id: { in: user.siteIds } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      ])
    : [[], [], []];
  const listOptions: Record<string, { value: string; label: string }[]> = {};
  if (current) {
    for (const f of current.fields.filter((x) => x.type === "LIST" && x.listCatalogKey)) {
      listOptions[f.key] = (await prisma.customCatalogValue.findMany({ where: { catalog: { key: f.listCatalogKey! }, active: true }, select: { code: true, label: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] })).map((v) => ({ value: v.code, label: v.label }));
    }
  }
  return (
    <>
      <PageHeader
        title="Catálogos personalizados"
        description="Crea catálogos sin programar (campos, validaciones y jerarquías) y administra sus valores. Los catálogos del sistema controlan etiquetas, orden y valores disponibles de las listas fijas."
      />
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card className="space-y-1 p-3" data-testid="custom-catalogs">
          {catalogs.map((c) => (
            <Link key={c.id} href={`?catalogo=${c.key}`} className={cn("flex items-center justify-between rounded px-2 py-1.5 text-sm hover:bg-accent", current?.id === c.id && "bg-accent font-medium")}>
              <span>{c.name}</span>
              <span className="flex gap-1">
                {c.system && <Badge variant="secondary">Sistema</Badge>}
                {!c.active && <Badge variant="destructive">Baja</Badge>}
                <Badge variant="outline">{c._count.values}</Badge>
              </span>
            </Link>
          ))}
          {build && (
            <details className="mt-3 border-t pt-3">
              <summary className="cursor-pointer text-sm font-medium">+ Nuevo catálogo</summary>
              <div className="mt-2">
                <CatalogForm initial={null} catalogs={catalogs.filter((c) => !c.system).map((c) => ({ id: c.id, name: c.name }))} />
              </div>
            </details>
          )}
        </Card>
        {current ? (
          <div className="space-y-4">
            <Card className="space-y-2 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold">{current.name}</h2>
                <Badge variant="outline">{current.key}</Badge>
                <Badge variant="secondary">{current.scope === "SITE" ? "Por sitio" : "Todos los sitios"}</Badge>
                {current.parentCatalog && <Badge variant="secondary">Hijo de {current.parentCatalog.name}</Badge>}
                <Badge variant="outline">Esquema v{current.schemaVersion}</Badge>
              </div>
              {current.description && <p className="text-sm text-muted-foreground">{current.description}</p>}
              {build && (
                <details>
                  <summary className="cursor-pointer text-sm text-muted-foreground">Editar catálogo</summary>
                  <div className="mt-2">
                    <CatalogForm
                      initial={{ id: current.id, key: current.key, name: current.name, description: current.description, scope: current.scope, parentCatalogId: current.parentCatalogId, system: current.system }}
                      catalogs={catalogs.filter((c) => !c.system && c.id !== current.id).map((c) => ({ id: c.id, name: c.name }))}
                    />
                  </div>
                </details>
              )}
            </Card>
            {!current.system && (
              <Card className="space-y-3 p-4">
                <h3 className="font-semibold">Campos</h3>
                <table className="w-full text-sm">
                  <thead className="text-left text-muted-foreground">
                    <tr>
                      <th className="p-1">Campo</th>
                      <th className="p-1">Clave</th>
                      <th className="p-1">Tipo</th>
                      <th className="p-1">Obligatorio</th>
                      <th className="p-1">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {current.fields.map((f) => (
                      <tr key={f.id} className="border-t">
                        <td className="p-1">{f.label}{f.personalData && <Badge variant="warning" className="ml-1">Dato personal</Badge>}</td>
                        <td className="p-1 font-mono text-xs">{f.key}</td>
                        <td className="p-1">{FIELD_TYPE_LABEL[f.type]}{f.listCatalogKey ? ` · ${f.listCatalogKey}` : ""}</td>
                        <td className="p-1">{f.required ? "Sí" : "No"}</td>
                        <td className="p-1">{f.active ? "Activo" : "Baja"}</td>
                      </tr>
                    ))}
                    {current.fields.length === 0 && (
                      <tr>
                        <td colSpan={5} className="p-2 text-muted-foreground">Sin campos adicionales: cada valor tiene código y nombre.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
                {build && <FieldEditor catalogKey={current.key} fields={current.fields.filter((f) => f.active).map((f) => ({ id: f.id, key: f.key, label: f.label, type: f.type, required: f.required, listCatalogKey: f.listCatalogKey, sortOrder: f.sortOrder, personalData: f.personalData, validation: f.validation as Record<string, unknown> | null }))} catalogs={catalogs.filter((c) => c.id !== current.id).map((c) => ({ key: c.key, name: c.name }))} />}
              </Card>
            )}
            <ValuesPanel
              catalogKey={current.key}
              scope={current.scope}
              system={current.system}
              canManage={manage}
              fields={current.fields.filter((f) => f.active).map((f) => ({ key: f.key, label: f.label, type: f.type, required: f.required }))}
              listOptions={listOptions}
              parents={parentValues.map((v) => ({ id: v.id, label: v.label }))}
              sites={sites}
              values={values.map((v) => ({ id: v.id, code: v.code, label: v.label, sortOrder: v.sortOrder, active: v.active, systemCode: v.systemCode, parentValueId: v.parentValueId, parentLabel: v.parentValue?.label ?? null, siteId: v.siteId, data: (v.data ?? {}) as Record<string, unknown> }))}
            />
          </div>
        ) : (
          <Card className="p-6 text-sm text-muted-foreground">Elige un catálogo de la lista{build ? " o crea uno nuevo" : ""}.</Card>
        )}
      </div>
    </>
  );
}
