import Link from "next/link";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { can, requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { MODULE_BY_KEY, MODULE_DEFS } from "@/lib/modules/registry";
import { TemplateEditor } from "./template-editor";

export const metadata = { title: "Plantillas de configuración" };
export const dynamic = "force-dynamic";

export default async function TemplatesPage() {
  const user = await requirePagePermission("config.view");
  const templates = await prisma.configTemplate.findMany({ where: { active: true }, include: { items: true }, orderBy: [{ system: "desc" }, { name: "asc" }] });
  const build = can(user, "config.build");
  const modules = MODULE_DEFS.map((m) => ({ key: m.key, name: m.name, depth: m.key.split(".").length - 1, mandatory: m.mandatory }));
  return (
    <>
      <PageHeader
        title="Plantillas de configuración"
        description="Conjuntos de módulos listos para aplicar a casetas o sitios (desde Módulos y acciones → Aplicar a varios). Solo el superadministrador las crea o edita."
        actions={
          <Link href="/admin/modulos" className={buttonVariants({ variant: "outline" })}>
            Volver a módulos
          </Link>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2" data-testid="templates">
        {templates.map((t) => (
          <Card key={t.id} className="space-y-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">{t.name}</h2>
              {t.system ? <Badge variant="secondary">Del sistema</Badge> : <Badge variant="outline">{t.key}</Badge>}
            </div>
            {t.description && <p className="text-sm text-muted-foreground">{t.description}</p>}
            <ul className="flex flex-wrap gap-1 text-xs">
              {t.items.map((i) => (
                <li key={i.moduleKey}>
                  <Badge variant={i.state === "ACTIVE" ? "success" : "destructive"}>
                    {MODULE_BY_KEY.get(i.moduleKey)?.name ?? i.moduleKey}: {i.state === "ACTIVE" ? "Activo" : "Inactivo"}
                  </Badge>
                </li>
              ))}
            </ul>
            {build && !t.system && (
              <TemplateEditor
                modules={modules}
                initial={{ id: t.id, key: t.key, name: t.name, description: t.description, items: t.items.map((i) => ({ moduleKey: i.moduleKey, state: i.state })) }}
              />
            )}
          </Card>
        ))}
      </div>
      {build && (
        <Card className="mt-6 p-4">
          <h2 className="mb-2 font-semibold">Nueva plantilla</h2>
          <TemplateEditor modules={modules} initial={null} />
        </Card>
      )}
    </>
  );
}
