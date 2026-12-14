"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PhotoSet } from "@/components/caseta/photo-set";
import { shiftLogAction } from "../turno/actions";

export function ShiftLogForm({ checkpointId }: { checkpointId: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [formKey, setFormKey] = useState(0);

  const submit = () => {
    setErrors({});
    setMsg(null);
    start(async () => {
      const r = await shiftLogAction({ checkpointId, text, photos });
      if (!r.ok) {
        setErrors(r.fields ?? {});
        setMsg({ ok: false, text: r.error });
        return;
      }
      setText("");
      setPhotos([]);
      setFormKey((k) => k + 1);
      setMsg({ ok: true, text: "Novedad registrada." });
      router.refresh();
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Nueva novedad</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4" key={formKey}>
        <div className="space-y-2">
          <Label htmlFor="novedad">¿Qué ocurrió?</Label>
          <Textarea id="novedad" rows={4} className="text-base" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ej. Ronda perimetral sin novedad; portón 3 con falla en el sensor…" />
          {errors.text && <p className="text-sm text-destructive">{errors.text}</p>}
        </div>
        <PhotoSet label="Foto" values={photos} onChange={setPhotos} max={3} error={errors.photos ?? errors["photos.0"]} hint="Opcional, hasta 3." />
        {msg && <p className={msg.ok ? "text-sm font-medium text-success" : "text-sm font-medium text-destructive"}>{msg.text}</p>}
        <Button size="lg" onClick={submit} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />} Guardar novedad
        </Button>
      </CardContent>
    </Card>
  );
}
