"use client";
import { useActionState } from "react";
import { Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { importEmployeesAction, type ImportState } from "./actions";

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importEmployeesAction, {});
  return (
    <div className="space-y-4">
      <form action={action} className="flex flex-wrap items-center gap-3">
        <Input type="file" name="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="max-w-sm" required aria-label="Archivo Excel" />
        <Button type="submit" disabled={pending}>
          <Upload /> {pending ? "Procesando…" : "Importar"}
        </Button>
      </form>
      {state.message && <Alert variant={state.done ? "success" : "destructive"}>{state.message}</Alert>}
      {state.errors && state.errors.length > 0 && (
        <div className="max-h-96 overflow-auto rounded border">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-muted">
              <tr>
                <th className="p-2 text-left">Fila</th>
                <th className="p-2 text-left">Error</th>
              </tr>
            </thead>
            <tbody>
              {state.errors.map((e, i) => (
                <tr key={i} className="border-t">
                  <td className="p-2 font-mono">{e.row}</td>
                  <td className="p-2">{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
