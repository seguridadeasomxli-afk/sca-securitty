"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { FIELD_TYPE_LABEL, FIELD_TYPES, type CustomFieldType } from "@/lib/custom-catalogs/schema";
import { deactivateDefinitionAction, saveBindingAction, saveDefinitionAction } from "./actions";

type Msg = { ok: boolean; text: string } | null;
function useRun() {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, okText: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  return { msg, busy, run };
}

type Def = { id: string; key: string; label: string; type: CustomFieldType; listCatalogKey: string | null; personalData: boolean; appliesTo: string[]; help: string; active: boolean; validation: Record<string, unknown> | null };

export function DefinitionForm({ entity, defs, catalogs, applies }: { entity: string; defs: Def[]; catalogs: { key: string; name: string }[]; applies: { value: string; label: string }[] }) {
  const blank = { id: "", key: "", label: "", type: "TEXT" as CustomFieldType, listCatalogKey: "", personalData: false, appliesTo: [] as string[], help: "", min: "", max: "", maxLength: "", pattern: "" };
  const [v, setV] = useState(blank);
  const { msg, busy, run } = useRun();
  const num = (s: string) => (s.trim() === "" ? undefined : Number(s));
  const edit = (d: Def) =>
    setV({ id: d.id, key: d.key, label: d.label, type: d.type, listCatalogKey: d.listCatalogKey ?? "", personalData: d.personalData, appliesTo: d.appliesTo, help: d.help, min: String(d.validation?.min ?? ""), max: String(d.validation?.max ?? ""), maxLength: String(d.validation?.maxLength ?? ""), pattern: String(d.validation?.pattern ?? "") });
  return (
    <div className="space-y-3" data-testid="definition-form">
      {defs.length > 0 && (
        <NativeSelect value={v.id} onChange={(e) => (e.target.value ? edit(defs.find((d) => d.id === e.target.value)!) : setV(blank))} aria-label="Campo a editar">
          <option value="">Campo nuevo</option>
          {defs.map((d) => (
            <option key={d.id} value={d.id}>
              Editar: {d.label}
              {d.active ? "" : " (baja)"}
            </option>
          ))}
        </NativeSelect>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <Input value={v.key} disabled={!!v.id} onChange={(e) => setV({ ...v, key: e.target.value })} placeholder="Clave (p. ej. orden_compra)" aria-label="Clave del campo" />
        <Input value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} placeholder="Etiqueta" aria-label="Etiqueta del campo" />
        <NativeSelect value={v.type} onChange={(e) => setV({ ...v, type: e.target.value as CustomFieldType })} aria-label="Tipo de campo">
          {FIELD_TYPES.map((t) => (
            <option key={t} value={t}>
              {FIELD_TYPE_LABEL[t]}
            </option>
          ))}
        </NativeSelect>
        {v.type === "LIST" && (
          <NativeSelect value={v.listCatalogKey} onChange={(e) => setV({ ...v, listCatalogKey: e.target.value })} aria-label="Catálogo de la lista">
            <option value="">Elige el catálogo…</option>
            {catalogs.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        )}
        {v.type === "NUMBER" && (
          <>
            <Input value={v.min} onChange={(e) => setV({ ...v, min: e.target.value })} placeholder="Mínimo" aria-label="Mínimo" />
            <Input value={v.max} onChange={(e) => setV({ ...v, max: e.target.value })} placeholder="Máximo" aria-label="Máximo" />
          </>
        )}
        {v.type === "TEXT" && (
          <>
            <Input value={v.maxLength} onChange={(e) => setV({ ...v, maxLength: e.target.value })} placeholder="Longitud máxima" aria-label="Longitud máxima" />
            <Input value={v.pattern} onChange={(e) => setV({ ...v, pattern: e.target.value })} placeholder="Formato (expresión regular)" aria-label="Formato" />
          </>
        )}
        <Input className="sm:col-span-2" value={v.help} onChange={(e) => setV({ ...v, help: e.target.value })} placeholder="Ayuda para el oficial (opcional)" aria-label="Ayuda" />
      </div>
      {applies.length > 0 && (
        <fieldset className="flex flex-wrap gap-3 text-sm">
          <legend className="mb-1 text-muted-foreground">Aplica a (vacío = todos)</legend>
          {applies.map((a) => (
            <label key={a.value} className="flex items-center gap-1">
              <input type="checkbox" checked={v.appliesTo.includes(a.value)} onChange={(e) => setV({ ...v, appliesTo: e.target.checked ? [...v.appliesTo, a.value] : v.appliesTo.filter((x) => x !== a.value) })} />
              {a.label}
            </label>
          ))}
        </fieldset>
      )}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={v.personalData} onChange={(e) => setV({ ...v, personalData: e.target.checked })} />
        Dato personal (se cifra, se enmascara y se borra al anonimizar)
      </label>
      {msg && <Alert variant={msg.ok ? "success" : "destructive"}>{msg.text}</Alert>}
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            run(
              () =>
                saveDefinitionAction({
                  id: v.id || undefined,
                  entity,
                  key: v.key,
                  label: v.label,
                  type: v.type,
                  listCatalogKey: v.type === "LIST" ? v.listCatalogKey || null : null,
                  personalData: v.personalData,
                  appliesTo: v.appliesTo,
                  help: v.help,
                  validation: { min: num(v.min), max: num(v.max), maxLength: num(v.maxLength), pattern: v.pattern.trim() || undefined },
                }),
              "Campo guardado.",
            )
          }
        >
          Guardar campo
        </Button>
        {v.id && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => deactivateDefinitionAction(v.id), "Campo dado de baja.")}>
            Dar de baja
          </Button>
        )}
      </div>
    </div>
  );
}

export function BindingForm({ defs, places }: { defs: { id: string; label: string }[]; places: { level: "ORGANIZATION" | "SITE" | "CHECKPOINT"; id: string; label: string }[] }) {
  const [v, setV] = useState({ definitionId: defs[0]?.id ?? "", place: places[0] ? `${places[0].level}:${places[0].id}` : "", state: "ACTIVE", required: false, sortOrder: "100", reason: "" });
  const { msg, busy, run } = useRun();
  if (!defs.length) return <p className="text-sm text-muted-foreground">Primero define un campo.</p>;
  return (
    <div className="space-y-3" data-testid="binding-form">
      <NativeSelect value={v.definitionId} onChange={(e) => setV({ ...v, definitionId: e.target.value })} aria-label="Campo">
        {defs.map((d) => (
          <option key={d.id} value={d.id}>
            {d.label}
          </option>
        ))}
      </NativeSelect>
      <NativeSelect value={v.place} onChange={(e) => setV({ ...v, place: e.target.value })} aria-label="Nivel">
        {places.map((p) => (
          <option key={`${p.level}:${p.id}`} value={`${p.level}:${p.id}`}>
            {p.label}
          </option>
        ))}
      </NativeSelect>
      <div className="grid gap-2 sm:grid-cols-3">
        <NativeSelect value={v.state} onChange={(e) => setV({ ...v, state: e.target.value })} aria-label="Estado">
          <option value="ACTIVE">Activo</option>
          <option value="INACTIVE">Inactivo</option>
          <option value="INHERIT">Heredado</option>
        </NativeSelect>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={v.required} disabled={v.state !== "ACTIVE"} onChange={(e) => setV({ ...v, required: e.target.checked })} />
          Obligatorio
        </label>
        <Input value={v.sortOrder} onChange={(e) => setV({ ...v, sortOrder: e.target.value })} aria-label="Orden" placeholder="Orden" />
      </div>
      <Input value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} placeholder="Motivo del cambio (obligatorio)" aria-label="Motivo" />
      {msg && <Alert variant={msg.ok ? "success" : "destructive"}>{msg.text}</Alert>}
      <Button
        size="sm"
        disabled={busy}
        onClick={() => {
          const [level, targetId] = v.place.split(":");
          run(() => saveBindingAction({ definitionId: v.definitionId, level, targetId, state: v.state, required: v.required, sortOrder: Number(v.sortOrder) || 0, reason: v.reason }), "Configuración guardada.");
        }}
      >
        Guardar
      </Button>
    </div>
  );
}
