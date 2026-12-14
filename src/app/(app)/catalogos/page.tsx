import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { CATALOG_GROUPS, CATALOGS } from "@/lib/catalogs/definitions";

export const metadata = { title: "Catálogos" };

export default async function CatalogsIndex() {
  const user = await requirePagePermission("catalogs.view");
  const visible = CATALOGS.filter((c) => user.permissions.has(c.viewPermission));
  return (
    <>
      <PageHeader title="Catálogos" description="Datos maestros de la organización, sitios, personas, vehículos y accesos." />
      <div className="space-y-8">
        {CATALOG_GROUPS.map((group) => {
          const items = visible.filter((c) => c.group === group);
          if (!items.length) return null;
          return (
            <section key={group}>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{group}</h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {items.map((c) => (
                  <Link key={c.key} href={`/catalogos/${c.key}`} className="group">
                    <Card className="flex h-full items-center justify-between gap-3 p-4 transition-colors group-hover:border-primary">
                      <div>
                        <p className="font-semibold">{c.title}</p>
                        {c.description && <p className="mt-1 text-sm text-muted-foreground">{c.description}</p>}
                      </div>
                      <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
                    </Card>
                  </Link>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
