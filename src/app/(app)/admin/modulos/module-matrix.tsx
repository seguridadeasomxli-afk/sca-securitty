"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, Save, Search } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { previewAction, saveMatrixAction } from "./actions";
import type { MatrixView } from "./view";

type State = "ACTIVE" | "INACTIVE" | null;
interface Draft {
  state: State;
  validFrom: string;
  validUntil: string;
  days: number[];
  from: string;
  to: string;
}

const ORIGIN: Record<string, string> = {
  DEFAULT: "Por defecto",
  PLATFORM: "Plataforma",
  ORGANIZATION: "Organización",
  SITE: "Sitio",
  CHECKPOINT: "Caseta",
  ROLE: "Rol",
  USER: "Usuario",
};
const DAYS = ["L", "M", "X", "J", "V", "S", "D"];

const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "");

function draftOf(r: MatrixView): Draft {
  const w = r.own?.schedule?.[0];
  return { state: r.own?.state ?? null, validFrom: toLocal(r.own?.validFrom ?? null), validUntil: toLocal(r.own?.validUntil ?? null), days: w?.days ?? [], from: w?.from ?? "", to: w?.to ?? "" };
}

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

/** Matriz de módulos y acciones con celdas de tres estados (Heredado / Activo / Inactivo). */
export function ModuleMatrix({ level, targetId, previewSiteId, rows: initial, canManage }: { level: string; targetId: string; previewSiteId: string | null; rows: MatrixView[]; canManage: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const base = useMemo(() => new Map(initial.map((r) => [r.key, draftOf(r)])), [initial]);
  const [drafts, setDrafts] = useState(() => new Map(base));
  const [q, setQ] = useState("");
  const [reason, setReason] = useState("");
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();

  const depth = (r: MatrixView) => (r.key.match(/\./g) ?? []).length;
  const changed = [...drafts.entries()].filter(([k, d]) => !same(d, base.get(k)!));
  const changes = changed.map(([moduleKey, d]) => ({
    moduleKey,
    level,
    targetId,
    state: d.state,
    validFrom: d.state && d.validFrom ? new Date(d.validFrom).toISOString() : null,
    validUntil: d.state && d.validUntil ? new Date(d.validUntil).toISOString() : null,
    schedule: d.state && d.from && d.to && d.days.length ? [{ days: d.days, from: d.from, to: d.to }] : null,
  }));

  const set = (key: string, patch: Partial<Draft>) => {
    setDrafts((m) => new Map(m).set(key, { ...m.get(key)!, ...patch }));
    setWarnings(null);
    setMsg(null);
  };

  const filtered = rows.filter((r) => {
    const t = q.trim().toLowerCase();
    return !t || r.name.toLowerCase().includes(t) || r.key.includes(t) || (r.parentKey && rows.find((p) => p.key === r.parentKey)?.name.toLowerCase().includes(t));
  });

  const preview = () =>
    start(async () => {
      const r = await previewAction({ level, targetId, previewSiteId, changes });
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setRows(r.rows);
      setWarnings(r.impact.warnings.length ? r.impact.warnings : ["Sin efectos adicionales."]);
    });

  const save = () =>
    start(async () => {
      const r = await saveMatrixAction({ changes, reason });
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setMsg({ ok: true, text: r.message });
      setReason("");
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar módulo o acción…" className="pl-9" aria-label="Buscar módulo" />
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm" data-testid="module-matrix">
          <thead className="bg-muted/50 text-left">
            <tr>
              <th className="p-2">Módulo / acción</th>
              <th className="p-2">Valor en este nivel</th>
              <th className="p-2">Efectivo (vista previa)</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => {
              const d = drafts.get(r.key)!;
              const dirty = !same(d, base.get(r.key)!);
              const options: { v: State; label: string }[] = [
                { v: null, label: "Heredado" },
                ...(level === "ROLE" ? [] : [{ v: "ACTIVE" as const, label: "Activo" }]),
                { v: "INACTIVE", label: "Inactivo" },
              ];
              return (
                <tr key={r.key} className={cn("border-t align-top", dirty && "bg-warning/10")} data-module={r.key}>
                  <td className="p-2" style={{ paddingLeft: `${0.5 + depth(r) * 1.25}rem` }}>
                    <span className={cn(depth(r) === 0 && "font-semibold")}>{r.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {r.key}
                      {r.scope === "site" && " · por sitio"}
                      {r.dependsOn.length > 0 && ` · requiere ${r.dependsOn.join(", ")}`}
                    </span>
                  </td>
                  <td className="p-2">
                    {r.editable ? (
                      <div className="space-y-2">
                        <div className="inline-flex overflow-hidden rounded-md border" role="radiogroup" aria-label={`Estado de ${r.name}`}>
                          {options.map((o) => (
                            <button
                              key={String(o.v)}
                              type="button"
                              role="radio"
                              aria-checked={d.state === o.v}
                              disabled={!canManage || busy}
                              onClick={() => set(r.key, { state: o.v })}
                              className={cn(
                                "px-3 py-1 text-xs font-medium",
                                d.state === o.v ? (o.v === "ACTIVE" ? "bg-success text-success-foreground" : o.v === "INACTIVE" ? "bg-destructive text-destructive-foreground" : "bg-primary text-primary-foreground") : "bg-background hover:bg-accent",
                              )}
                            >
                              {o.label}
                            </button>
                          ))}
                        </div>
                        {d.state && (
                          <details className="text-xs" open={!!(d.validFrom || d.validUntil || d.from)}>
                            <summary className="cursor-pointer text-muted-foreground">Vigencia y horario (opcional)</summary>
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              <label className="space-y-1">
                                <span>Desde</span>
                                <Input type="datetime-local" value={d.validFrom} disabled={!canManage} onChange={(e) => set(r.key, { validFrom: e.target.value })} />
                              </label>
                              <label className="space-y-1">
                                <span>Hasta</span>
                                <Input type="datetime-local" value={d.validUntil} disabled={!canManage} onChange={(e) => set(r.key, { validUntil: e.target.value })} />
                              </label>
                              <div className="space-y-1 sm:col-span-2">
                                <span>Horario (hora local del sitio)</span>
                                <div className="flex flex-wrap items-center gap-1">
                                  {DAYS.map((label, i) => (
                                    <button
                                      key={label}
                                      type="button"
                                      disabled={!canManage}
                                      onClick={() => set(r.key, { days: d.days.includes(i + 1) ? d.days.filter((x) => x !== i + 1) : [...d.days, i + 1].sort() })}
                                      className={cn("size-7 rounded border text-xs", d.days.includes(i + 1) ? "bg-primary text-primary-foreground" : "bg-background")}
                                      aria-pressed={d.days.includes(i + 1)}
                                    >
                                      {label}
                                    </button>
                                  ))}
                                  <Input type="time" className="w-28" value={d.from} disabled={!canManage} onChange={(e) => set(r.key, { from: e.target.value })} aria-label="Hora de inicio" />
                                  <span>a</span>
                                  <Input type="time" className="w-28" value={d.to} disabled={!canManage} onChange={(e) => set(r.key, { to: e.target.value })} aria-label="Hora de fin" />
                                </div>
                              </div>
                            </div>
                          </details>
                        )}
                        {r.own?.reason && !dirty && <p className="text-xs text-muted-foreground">Motivo: {r.own.reason}</p>}
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">{r.note}</span>
                    )}
                  </td>
                  <td className="p-2">
                    {r.effective && (
                      <div className="space-y-1">
                        <Badge variant={r.effective.enabled ? "success" : "destructive"}>{r.effective.enabled ? "Activo" : "Inactivo"}</Badge>
                        <span className="ml-2 text-xs text-muted-foreground">Origen: {ORIGIN[r.effective.origin] ?? r.effective.origin}</span>
                        {r.effective.why && <p className="text-xs text-muted-foreground">{r.effective.why}</p>}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {canManage && (
        <div className="space-y-3 rounded-lg border p-4">
          <p className="text-sm font-medium">{changes.length} cambio(s) sin guardar</p>
          <div className="space-y-1">
            <Label htmlFor="reason">Motivo del cambio (obligatorio)</Label>
            <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Ej. La caseta 3 solo atiende carga a partir del lunes." />
          </div>
          {warnings && (
            <Alert variant="warning" data-testid="impact">
              {warnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
            </Alert>
          )}
          {msg && <Alert variant={msg.ok ? "success" : "destructive"}>{msg.text}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={preview} disabled={busy || changes.length === 0}>
              <Eye /> Vista previa e impacto
            </Button>
            <Button type="button" onClick={save} disabled={busy || changes.length === 0 || reason.trim().length < 5}>
              <Save /> Guardar cambios
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Al guardar se pide confirmar tu identidad. Cada cambio queda en el historial con tu nombre y el motivo.</p>
        </div>
      )}
    </div>
  );
}
