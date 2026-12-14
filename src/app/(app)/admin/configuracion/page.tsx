import { Save } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { requirePagePermission } from "@/lib/auth/session";
import { getSettings, SETTINGS, type SettingKey } from "@/lib/settings";
import { saveSettingsAction } from "./actions";

export const metadata = { title: "Configuración" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ guardado?: string; error?: string }> }) {
  await requirePagePermission("settings.manage");
  const sp = await searchParams;
  const values = await getSettings();
  return (
    <>
      <PageHeader title="Configuración global" description="Retención de datos personales (LFPDPPP), notificaciones y aviso de privacidad." />
      {sp.guardado && <Alert variant="success" className="mb-4">Configuración guardada.</Alert>}
      {sp.error && <Alert variant="destructive" className="mb-4">{sp.error}</Alert>}
      <Card className="max-w-3xl p-6">
        <form action={saveSettingsAction} className="space-y-6">
          {(Object.keys(SETTINGS) as SettingKey[]).map((key) => {
            const def = SETTINGS[key];
            return (
              <div key={key} className="space-y-2">
                <Label htmlFor={key}>{def.label}</Label>
                {String(def.default).length > 120 ? (
                  <Textarea id={key} name={key} defaultValue={String(values[key])} rows={5} />
                ) : (
                  <Input id={key} name={key} defaultValue={String(values[key])} type={typeof def.default === "number" ? "number" : "text"} />
                )}
                <p className="text-xs text-muted-foreground">{def.help}</p>
              </div>
            );
          })}
          <Button type="submit" size="lg">
            <Save /> Guardar
          </Button>
        </form>
      </Card>
    </>
  );
}
