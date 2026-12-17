"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { saveRestrictionAction } from "../../actions";

export function RestrictionForm(props: {
  catalogKey: string;
  level: "SITE" | "CHECKPOINT";
  targetId: string;
  values: { id: string; name: string; blockedByParent: boolean }[];
  allowed: string[] | null;
  canManage: boolean;
}) {
  const router = useRouter();
  const [restricted, setRestricted] = useState(props.allowed !== null);
  const [sel, setSel] = useState<Set<string>>(new Set(props.allowed ?? props.values.map((v) => v.id)));
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const save = () =>
    start(async () => {
      const r = await saveRestrictionAction({ catalogKey: props.catalogKey, level: props.level, targetId: props.targetId, allowedIds: restricted ? [...sel] : null, reason });
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  return (
    <Card className="space-y-4 p-4" data-testid="availability">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" checked={restricted} disabled={!props.canManage} onChange={(e) => setRestricted(e.target.checked)} />
        Restringir: ofrecer solo los valores marcados
      </label>
      <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
        {props.values.map((v) => (
          <label key={v.id} className={`flex items-center gap-2 text-sm ${v.blockedByParent ? "text-muted-foreground line-through" : ""}`}>
            <input
              type="checkbox"
              disabled={!props.canManage || !restricted}
              checked={restricted ? sel.has(v.id) : !v.blockedByParent}
              onChange={(e) => setSel((s) => { const n = new Set(s); if (e.target.checked) n.add(v.id); else n.delete(v.id); return n; })}
              aria-label={v.name}
            />
            {v.name}
            {v.blockedByParent && <span className="text-xs">(el sitio no lo permite)</span>}
          </label>
        ))}
      </div>
      {props.canManage && (
        <>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Motivo (obligatorio)" aria-label="Motivo" />
          {msg && <Alert variant={msg.ok ? "success" : "destructive"}>{msg.text}</Alert>}
          <Button type="button" onClick={save} disabled={busy || reason.trim().length < 5}>
            Guardar disponibilidad
          </Button>
        </>
      )}
    </Card>
  );
}
