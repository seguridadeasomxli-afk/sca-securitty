"use client";
import { useActionState, useRef } from "react";
import { Check, Eye } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { importCatalogAction, type CatalogImportState } from "../../actions";

const ACTION = { create: "Alta", update: "Actualización", error: "Error" } as const;

export function CatalogImportForm({ catalogKey }: { catalogKey: string }) {
  const [state, action, pending] = useActionState<CatalogImportState, FormData>(importCatalogAction.bind(null, catalogKey), {});
  const mode = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-4" data-testid="catalog-import">
      <form action={action} className="flex flex-wrap items-center gap-3">
        <Input type="file" name="file" accept=".xlsx" className="max-w-sm" required aria-label="Archivo Excel" />
        <input ref={mode} type="hidden" name="mode" defaultValue="preview" />
        <Button type="submit" variant="outline" disabled={pending} onClick={() => mode.current && (mode.current.value = "preview")}>
          <Eye /> Vista previa
        </Button>
        <Button type="submit" disabled={pending || !state.ok || state.applied} onClick={() => mode.current && (mode.current.value = "apply")}>
          <Check /> Confirmar importación
        </Button>
      </form>
      {state.message && <Alert variant={state.applied ? "success" : state.ok ? "default" : "destructive"}>{state.message}</Alert>}
      {state.results && state.results.length > 0 && (
        <div className="max-h-96 overflow-auto rounded border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted">
              <tr>
                <th className="p-2 text-left">Fila</th>
                <th className="p-2 text-left">Resultado</th>
                <th className="p-2 text-left">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {state.results.map((r, i) => (
                <tr key={i} className="border-t">
                  <td className="p-2 font-mono">{r.row}</td>
                  <td className={`p-2 ${r.action === "error" ? "text-destructive" : ""}`}>{ACTION[r.action]}</td>
                  <td className="p-2">{r.message ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
