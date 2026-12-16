import { notFound } from "next/navigation";
import Link from "next/link";
import { IdCard, Trash2 } from "lucide-react";
import { CatalogForm } from "@/components/app/catalog-form";
import { PageHeader } from "@/components/app/page-header";
import { RecordHistory } from "@/components/app/record-history";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { getCatalog } from "@/lib/catalogs/definitions";
import { recordToFormValues, toClientFields } from "@/lib/catalogs/present";
import { entityName, getCatalogRecord, loadRelationOptions } from "@/lib/catalogs/service";
import { deleteCatalogAction, saveCatalogAction } from "../../actions";

export default async function EditCatalogRecordPage({ params }: { params: Promise<{ catalog: string; id: string }> }) {
  const { catalog, id } = await params;
  const def = getCatalog(catalog);
  if (!def) notFound();
  const user = await requirePagePermission(def.viewPermission);
  const record = await getCatalogRecord(def, user, id);
  if (!record) notFound();
  const canManage = user.permissions.has(def.managePermission);
  const relationOptions = await loadRelationOptions(def, user);
  const values = recordToFormValues(def.fields, def.fromRecord ? def.fromRecord(record) : record);
  const alreadyInactive = def.deleteMode === "active" && record.active === false;

  return (
    <>
      <PageHeader
        title={`${canManage ? "Editar" : "Detalle de"} ${def.singular}`}
        description={def.title}
        actions={
          canManage && (
            <div className="flex gap-2">
              {def.key === "empleados" && (
                <Link href={`/gafetes/${encodeURIComponent(id)}`} className={buttonVariants({ variant: "outline" })}>
                  <IdCard /> Gafete firmado
                </Link>
              )}
              {!alreadyInactive && (
                <form action={deleteCatalogAction.bind(null, catalog, id)}>
                  <Button variant="destructive" type="submit">
                    <Trash2 /> {def.deleteMode === "active" ? "Desactivar" : "Dar de baja"}
                  </Button>
                </form>
              )}
            </div>
          )
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="p-6">
          <CatalogForm
            fields={toClientFields(def)}
            initialValues={values}
            relationOptions={relationOptions}
            action={saveCatalogAction.bind(null, catalog, id)}
            cancelHref={`/catalogos/${catalog}`}
            readOnly={!canManage}
          />
        </Card>
        {user.permissions.has("audit.view") && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Historial de cambios</CardTitle>
            </CardHeader>
            <CardContent>
              <RecordHistory entityType={entityName(def)} entityId={id} />
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
