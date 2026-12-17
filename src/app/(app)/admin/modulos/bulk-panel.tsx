"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Copy, LayoutTemplate } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { applyTemplateAction, copyConfigAction } from "./actions";

type Opt = { id: string; label: string };

/** Aplicar plantilla o copiar la configuración de otra caseta/sitio a varios objetivos. */
export function BulkPanel({ templates, checkpoints, sites }: { templates: Opt[]; checkpoints: Opt[]; sites: Opt[] }) {
  const router = useRouter();
  const [level, setLevel] = useState<"CHECKPOINT" | "SITE">("CHECKPOINT");
  const [mode, setMode] = useState<"template" | "copy">("template");
  const [source, setSource] = useState("");
  const [targets, setTargets] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const list = level === "CHECKPOINT" ? checkpoints : sites;
  const sources = mode === "template" ? templates : list;

  const run = () =>
    start(async () => {
      const r =
        mode === "template"
          ? await applyTemplateAction({ templateId: source, level, targets, reason })
          : await copyConfigAction({ level, sourceId: source, targets: targets.filter((t) => t !== source), reason });
      setMsg(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) {
        setTargets([]);
        setReason("");
        router.refresh();
      }
    });

  return (
    <Card className="mt-6 space-y-3 p-4" data-testid="bulk-panel">
      <h2 className="flex items-center gap-2 font-semibold">
        <LayoutTemplate className="size-4" /> Aplicar a varios
      </h2>
      <div className="flex flex-wrap gap-3 text-sm">
        <NativeSelect className="w-56" value={mode} onChange={(e) => { setMode(e.target.value as "template" | "copy"); setSource(""); }} aria-label="Modo">
          <option value="template">Aplicar plantilla</option>
          <option value="copy">Copiar de otra caseta / sitio</option>
        </NativeSelect>
        <NativeSelect className="w-40" value={level} onChange={(e) => { setLevel(e.target.value as "CHECKPOINT" | "SITE"); setTargets([]); setSource(""); }} aria-label="Nivel">
          <option value="CHECKPOINT">Casetas</option>
          <option value="SITE">Sitios</option>
        </NativeSelect>
        <NativeSelect className="w-72" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Origen">
          <option value="">{mode === "template" ? "Elige la plantilla…" : "Copiar desde…"}</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid max-h-56 gap-1 overflow-y-auto rounded border p-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {list.map((t) => (
          <label key={t.id} className="flex items-center gap-2">
            <input type="checkbox" checked={targets.includes(t.id)} onChange={(e) => setTargets((v) => (e.target.checked ? [...v, t.id] : v.filter((x) => x !== t.id)))} />
            {t.label}
          </label>
        ))}
      </div>
      <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Motivo (obligatorio)" aria-label="Motivo" />
      {msg && <Alert variant={msg.ok ? "success" : "destructive"}>{msg.text}</Alert>}
      <Button type="button" onClick={run} disabled={busy || !source || targets.length === 0 || reason.trim().length < 5}>
        {mode === "template" ? <LayoutTemplate /> : <Copy />} {mode === "template" ? "Aplicar plantilla" : "Copiar configuración"} ({targets.length})
      </Button>
    </Card>
  );
}
