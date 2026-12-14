import { Download } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { EMPLOYEE_IMPORT_COLUMNS } from "@/lib/import/employees";
import { ImportForm } from "./import-form";

export const metadata = { title: "Importar empleados" };

export default async function ImportEmployeesPage() {
  await requirePagePermission("employees.import");
  return (
    <>
      <PageHeader title="Importación masiva de empleados" description="Altas y actualizaciones desde Excel. El número de empleado identifica al registro." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Descarga la plantilla</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>Columnas (en este orden):</p>
            <ol className="list-decimal pl-5 text-muted-foreground">
              {EMPLOYEE_IMPORT_COLUMNS.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ol>
            <a href="/api/catalogos/empleados/plantilla" className="inline-flex items-center gap-2 font-semibold text-primary hover:underline">
              <Download className="size-4" /> plantilla_empleados.xlsx
            </a>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">2. Sube el archivo</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              Se valida todo el archivo antes de guardar: si hay un error en cualquier fila no se importa nada. Máximo 5,000 filas y 5 MB.
            </p>
            <ImportForm />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
