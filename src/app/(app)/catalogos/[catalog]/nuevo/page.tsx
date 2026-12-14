import { notFound } from "next/navigation";
import { newRecordLabel } from "@/lib/catalogs/types";
import { CatalogForm } from "@/components/app/catalog-form";
import { PageHeader } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { getCatalog } from "@/lib/catalogs/definitions";
import { defaultFormValues, toClientFields } from "@/lib/catalogs/present";
import { loadRelationOptions } from "@/lib/catalogs/service";
import { saveCatalogAction } from "../../actions";

export default async function NewCatalogRecordPage({ params }: { params: Promise<{ catalog: string }> }) {
  const { catalog } = await params;
  const def = getCatalog(catalog);
  if (!def) notFound();
  const user = await requirePagePermission(def.managePermission);
  const relationOptions = await loadRelationOptions(def, user);
  return (
    <>
      <PageHeader title={newRecordLabel(def)} description={def.title} />
      <Card className="max-w-4xl p-6">
        <CatalogForm
          fields={toClientFields(def)}
          initialValues={defaultFormValues(def.fields)}
          relationOptions={relationOptions}
          action={saveCatalogAction.bind(null, catalog, null)}
          cancelHref={`/catalogos/${catalog}`}
        />
      </Card>
    </>
  );
}
