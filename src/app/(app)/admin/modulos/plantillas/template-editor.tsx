"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { deactivateTemplateAction, saveTemplateAction } from "../actions";

type Item = { moduleKey: string; state: "ACTIVE" | "INACTIVE" };
type Initial = { id: string; key: string; name: string; description: string; items: Item[] } | null;

export function TemplateEditor({ modules, initial }: { modules: { key: string; name: string; depth: number; mandatory: boolean }[]; initial: Initial }) {
  const router = useRouter();
  const [open, setOpen] = useState(!initial);
  const [key, setKey] = useState(initial?.key ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [items, setItems] = useState<Record<string, Item["state"]>>(Object.fromEntries((initial?.items ?? []).map((i) => [i.moduleKey, i.state])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Editar
      </Button>
    );
  const save = () =>
    start(async () => {
      const r = await saveTemplateAction({
        id: initial?.id,
        key,
        name,
        description,
        items: Object.entries(items).map(([moduleKey, state]) => ({ moduleKey, state })),
      });
      setMsg(r.ok ? { ok: true, text: "Plantilla guardada." } : { ok: false, text: r.error });
      if (r.ok) {
        if (!initial) {
          setKey("");
          setName("");
          setDescription("");
          setItems({});
        }
        router.refresh();
      }
    });
  return (
    <div className="space-y-2" data-testid="template-editor">
      <div className="grid gap-2 sm:grid-cols-2">
        <Input value={key} onChange={(e) => setKey(e.target.value)} placeholder="Clave (p. ej. solo_peatonal)" aria-label="Clave" />
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre" aria-label="Nombre" />
      </div>
      <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Descripción" aria-label="Descripción" />
      <div className="max-h-72 space-y-1 overflow-y-auto rounded border p-2 text-sm">
        {modules.map((m) => (
          <div key={m.key} className="flex items-center justify-between gap-2" style={{ paddingLeft: m.depth * 12 }}>
            <span className={m.depth === 0 ? "font-medium" : ""}>{m.name}</span>
            <NativeSelect
              className="h-8 w-32"
              value={items[m.key] ?? ""}
              aria-label={`Estado de ${m.name}`}
              disabled={m.mandatory}
              onChange={(e) =>
                setItems((v) => {
                  const n = { ...v };
                  if (e.target.value) n[m.key] = e.target.value as Item["state"];
                  else delete n[m.key];
                  return n;
                })
              }
            >
              <option value="">Sin cambio</option>
              <option value="ACTIVE">Activo</option>
              <option value="INACTIVE">Inactivo</option>
            </NativeSelect>
          </div>
        ))}
      </div>
      {msg && <Alert variant={msg.ok ? "success" : "destructive"}>{msg.text}</Alert>}
      <div className="flex gap-2">
        <Button size="sm" onClick={save} disabled={busy}>
          Guardar plantilla
        </Button>
        {initial && (
          <Button
            size="sm"
            variant="destructive"
            disabled={busy}
            onClick={() =>
              start(async () => {
                const r = await deactivateTemplateAction(initial.id);
                if (r.ok) router.refresh();
                else setMsg({ ok: false, text: r.error });
              })
            }
          >
            Dar de baja
          </Button>
        )}
      </div>
    </div>
  );
}
