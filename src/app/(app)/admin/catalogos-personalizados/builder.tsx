"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { FIELD_TYPE_LABEL, FIELD_TYPES, type CustomFieldType } from "@/lib/custom-catalogs/schema";
import { deactivateFieldAction, saveCatalogAction, saveFieldAction, saveValueAction } from "./actions";

type Msg = { ok: boolean; text: string } | null;
function useRun() {
  const router = useRouter();
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, okText: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: okText } : { ok: false, text: r.error });
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });
  return { msg, busy, run };
}

export function CatalogForm({ initial, catalogs }: { initial: { id: string; key: string; name: string; description: string; scope: "GLOBAL" | "SITE"; parentCatalogId: string | null; system: boolean } | null; catalogs: { id: string; name: string }[] }) {
  const router = useRouter();
  const [v, setV] = useState({ key: initial?.key ?? "", name: initial?.name ?? "", description: initial?.description ?? "", scope: initial?.scope ?? "GLOBAL", parentCatalogId: initial?.parentCatalogId ?? "" });
  const { msg, busy, run } = useRun();
  return (
    <div className="space-y-2" data-testid="catalog-form">
      <Input value={v.key} disabled={!!initial} onChange={(e) => setV({ ...v, key: e.target.value })} placeholder="Clave (p. ej. andenes_cliente)" aria-label="Clave del catálogo" />
      <Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Nombre" aria-label="Nombre del catálogo" />
      <Input value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} placeholder="Descripción" aria-label="Descripción del catálogo" />
      {!initial?.system && (
        <div className="grid gap-2 sm:grid-cols-2">
          <NativeSelect value={v.scope} onChange={(e) => setV({ ...v, scope: e.target.value as "GLOBAL" | "SITE" })} aria-label="Alcance">
            <option value="GLOBAL">Todos los sitios</option>
            <option value="SITE">Por sitio</option>
          </NativeSelect>
          <NativeSelect value={v.parentCatalogId} onChange={(e) => setV({ ...v, parentCatalogId: e.target.value })} aria-label="Catálogo padre">
            <option value="">Sin jerarquía</option>
            {catalogs.map((c) => (
              <option key={c.id} value={c.id}>
                Hijo de: {c.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {msg && <Alert variant={msg.ok ? "success" : "destructive"}>{msg.text}</Alert>}
      <Button
        size="sm"
        disabled={busy}
        onClick={() =>
          run(async () => {
            const r = await saveCatalogAction({ id: initial?.id, ...v, parentCatalogId: v.parentCatalogId || null });
            if (r.ok && !initial) router.push(`?catalogo=${r.key}`);
            return r;
          }, "Catálogo guardado.")
        }
      >
        Guardar catálogo
      </Button>
    </div>
  );
}

type FieldRow = { id: string; key: string; label: string; type: CustomFieldType; required: boolean; listCatalogKey: string | null; sortOrder: number; personalData: boolean; validation: Record<string, unknown> | null };

export function FieldEditor({ catalogKey, fields, catalogs }: { catalogKey: string; fields: FieldRow[]; catalogs: { key: string; name: string }[] }) {
  const blank = { id: "", key: "", label: "", type: "TEXT" as CustomFieldType, required: false, listCatalogKey: "", sortOrder: (fields.length + 1) * 10, personalData: false, min: "", max: "", maxLength: "", pattern: "" };
  const [v, setV] = useState(blank);
  const { msg, busy, run } = useRun();
  const edit = (f: FieldRow) =>
    setV({ id: f.id, key: f.key, label: f.label, type: f.type, required: f.required, listCatalogKey: f.listCatalogKey ?? "", sortOrder: f.sortOrder, personalData: f.personalData, min: String(f.validation?.min ?? ""), max: String(f.validation?.max ?? ""), maxLength: String(f.validation?.maxLength ?? ""), pattern: String(f.validation?.pattern ?? "") });
  const num = (s: string) => (s.trim() === "" ? undefined : Number(s));
  return (
    <div className="space-y-2 rounded border p-3" data-testid="field-editor">
      <div className="flex flex-wrap gap-1 text-xs">
        {fields.map((f) => (
          <Button key={f.id} size="sm" variant="outline" onClick={() => edit(f)}>
            Editar «{f.label}»
          </Button>
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input value={v.key} onChange={(e) => setV({ ...v, key: e.target.value })} placeholder="Clave (p. ej. cliente)" aria-label="Clave del campo" />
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
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={v.required} onChange={(e) => setV({ ...v, required: e.target.checked })} /> Obligatorio
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={v.personalData} onChange={(e) => setV({ ...v, personalData: e.target.checked })} /> Dato personal
        </label>
      </div>
      {msg && <Alert variant={msg.ok ? "success" : "destructive"}>{msg.text}</Alert>}
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={busy}
          onClick={() =>
            run(
              () =>
                saveFieldAction(catalogKey, {
                  id: v.id || undefined,
                  key: v.key,
                  label: v.label,
                  type: v.type,
                  required: v.required,
                  personalData: v.personalData,
                  sortOrder: v.sortOrder,
                  listCatalogKey: v.type === "LIST" ? v.listCatalogKey || null : null,
                  validation: v.type === "NUMBER" ? { min: num(v.min), max: num(v.max) } : v.type === "TEXT" ? { maxLength: num(v.maxLength), pattern: v.pattern || undefined } : null,
                }),
              "Campo guardado.",
              () => setV(blank),
            )
          }
        >
          {v.id ? "Guardar campo" : "Agregar campo"}
        </Button>
        {v.id && (
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => run(() => deactivateFieldAction(catalogKey, v.id), "Campo dado de baja.", () => setV(blank))}>
            Dar de baja
          </Button>
        )}
      </div>
    </div>
  );
}

type ValueRow = { id: string; code: string; label: string; sortOrder: number; active: boolean; systemCode: string | null; parentValueId: string | null; parentLabel: string | null; siteId: string | null; data: Record<string, unknown> };

export function ValuesPanel(props: {
  catalogKey: string;
  scope: "GLOBAL" | "SITE";
  system: boolean;
  canManage: boolean;
  fields: { key: string; label: string; type: CustomFieldType; required: boolean }[];
  listOptions: Record<string, { value: string; label: string }[]>;
  parents: { id: string; label: string }[];
  sites: { id: string; name: string }[];
  values: ValueRow[];
}) {
  const blank = { id: "", code: "", label: "", sortOrder: (props.values.length + 1) * 10, active: true, parentValueId: "", siteId: props.sites[0]?.id ?? "", data: {} as Record<string, unknown>, system: false };
  const [v, setV] = useState(blank);
  const { msg, busy, run } = useRun();
  const siteName = new Map(props.sites.map((s) => [s.id, s.name]));
  return (
    <Card className="space-y-3 p-4" data-testid="values-panel">
      <h3 className="font-semibold">Valores</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="p-1">Orden</th>
              <th className="p-1">Código</th>
              <th className="p-1">Nombre</th>
              {props.parents.length > 0 && <th className="p-1">Padre</th>}
              {props.scope === "SITE" && <th className="p-1">Sitio</th>}
              {props.fields.map((f) => (
                <th key={f.key} className="p-1">{f.label}</th>
              ))}
              <th className="p-1">Estado</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {props.values.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="p-1">{r.sortOrder}</td>
                <td className="p-1 font-mono text-xs">{r.code}{r.systemCode && <Badge variant="secondary" className="ml-1">Sistema</Badge>}</td>
                <td className="p-1">{r.label}</td>
                {props.parents.length > 0 && <td className="p-1">{r.parentLabel}</td>}
                {props.scope === "SITE" && <td className="p-1">{r.siteId ? siteName.get(r.siteId) : "Todos"}</td>}
                {props.fields.map((f) => (
                  <td key={f.key} className="p-1">{f.type === "BOOLEAN" ? (r.data[f.key] ? "Sí" : "No") : String(r.data[f.key] ?? "")}</td>
                ))}
                <td className="p-1">{r.active ? "Activo" : "Baja"}</td>
                <td className="p-1">
                  {props.canManage && (
                    <Button size="sm" variant="ghost" onClick={() => setV({ id: r.id, code: r.code, label: r.label, sortOrder: r.sortOrder, active: r.active, parentValueId: r.parentValueId ?? "", siteId: r.siteId ?? "", data: r.data, system: !!r.systemCode })}>
                      Editar
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {props.canManage && (
        <div className="space-y-2 rounded border p-3" data-testid="value-form">
          <p className="text-sm font-medium">{v.id ? "Editar valor" : "Nuevo valor"}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <Input value={v.code} disabled={v.system} onChange={(e) => setV({ ...v, code: e.target.value })} placeholder="Código" aria-label="Código del valor" />
            <Input value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} placeholder="Nombre" aria-label="Nombre del valor" />
            <Input type="number" value={v.sortOrder} onChange={(e) => setV({ ...v, sortOrder: Number(e.target.value) })} aria-label="Orden" />
            {props.parents.length > 0 && (
              <NativeSelect value={v.parentValueId} onChange={(e) => setV({ ...v, parentValueId: e.target.value })} aria-label="Valor padre">
                <option value="">Elige el padre…</option>
                {props.parents.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </NativeSelect>
            )}
            {props.scope === "SITE" && (
              <NativeSelect value={v.siteId} onChange={(e) => setV({ ...v, siteId: e.target.value })} aria-label="Sitio del valor">
                {props.sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            )}
            {props.fields.map((f) =>
              f.type === "BOOLEAN" ? (
                <label key={f.key} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={!!v.data[f.key]} onChange={(e) => setV({ ...v, data: { ...v.data, [f.key]: e.target.checked } })} /> {f.label}
                </label>
              ) : f.type === "LIST" ? (
                <NativeSelect key={f.key} value={String(v.data[f.key] ?? "")} onChange={(e) => setV({ ...v, data: { ...v.data, [f.key]: e.target.value } })} aria-label={f.label}>
                  <option value="">{f.label}{f.required ? " *" : ""}</option>
                  {(props.listOptions[f.key] ?? []).map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </NativeSelect>
              ) : (
                <Input key={f.key} type={f.type === "NUMBER" ? "number" : f.type === "DATE" ? "date" : "text"} value={String(v.data[f.key] ?? "")} onChange={(e) => setV({ ...v, data: { ...v.data, [f.key]: e.target.value } })} placeholder={`${f.label}${f.required ? " *" : ""}`} aria-label={f.label} />
              ),
            )}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> Activo
          </label>
          {msg && <Alert variant={msg.ok ? "success" : "destructive"}>{msg.text}</Alert>}
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                run(
                  () => saveValueAction(props.catalogKey, v.id || null, { code: v.code, label: v.label, sortOrder: v.sortOrder, active: v.active, parentValueId: v.parentValueId || null, siteId: props.scope === "SITE" ? v.siteId || null : null, data: v.data }),
                  "Valor guardado.",
                  () => setV(blank),
                )
              }
            >
              Guardar valor
            </Button>
            {v.id && (
              <Button size="sm" variant="ghost" onClick={() => setV(blank)}>
                Cancelar
              </Button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
