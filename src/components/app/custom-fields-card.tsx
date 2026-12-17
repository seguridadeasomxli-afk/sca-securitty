import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { displayCustomFields } from "@/lib/custom-fields/service";
import type { CustomFieldEntity } from "@/lib/custom-fields/rules";

/** Campos personalizados de un registro (C7). Los datos personales siempre se muestran enmascarados. */
export async function CustomFieldsCard({ entity, values, version }: { entity: CustomFieldEntity; values: unknown; version?: number }) {
  const fields = await displayCustomFields(entity, values);
  if (!fields.length) return null;
  return (
    <Card data-testid="record-custom-fields">
      <CardHeader>
        <CardTitle className="text-base">Datos adicionales</CardTitle>
      </CardHeader>
      <CardContent className="divide-y">
        {fields.map((f) => (
          <div key={f.key} className="grid grid-cols-3 gap-2 py-2 text-sm">
            <dt className="text-muted-foreground">{f.label}</dt>
            <dd className="col-span-2 font-medium">{f.value}</dd>
          </div>
        ))}
        {version !== undefined && version > 0 && <p className="pt-2 text-xs text-muted-foreground">Capturado con la versión {version} de los campos.</p>}
      </CardContent>
    </Card>
  );
}
