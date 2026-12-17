import Link from "next/link";
import { notFound } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { getCatalog } from "@/lib/catalogs/definitions";
import { CatalogImportForm } from "./import-form";

export const metadata = { title: "Importar catálogo" };
export const dynamic = "force-dynamic";

export default async function CatalogImportPage({ params }: { params: Promise<{ catalog: string }> }) {
  const { catalog } = await params;
  const def = getCatalog(catalog);
  if (!def?.excel) notFound();
  await requirePagePermission(def.managePermission);
  return (
    <>
      <PageHeader
        title={`Importar ${def.title.toLowerCase()}`}
        description="Descarga la plantilla (o la exportación actual), edítala y súbela. Primero verás una vista previa fila por fila; nada se guarda hasta confirmar."
        actions={
          <>
            <a href={`/api/catalogos/${catalog}/excel?plantilla=1`} className={buttonVariants({ variant: "outline" })}>
              <FileSpreadsheet /> Plantilla
            </a>
            <Link href={`/catalogos/${catalog}`} className={buttonVariants({ variant: "outline" })}>
              Volver
            </Link>
          </>
        }
      />
      <Card className="p-4">
        <CatalogImportForm catalogKey={catalog} />
      </Card>
    </>
  );
}
