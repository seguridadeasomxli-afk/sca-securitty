import { Badge } from "@/components/ui/badge";
import { expiryState, getPath } from "@/lib/catalogs/present";
import type { ColumnDef } from "@/lib/catalogs/types";
import { maskTail } from "@/lib/mask";

function ymd(d: Date) {
  // Fechas sin hora se guardan a mediodía UTC (D-018)
  const [y, m, day] = d.toISOString().slice(0, 10).split("-");
  return `${day}/${m}/${y}`;
}

export function CatalogCell({ row, column }: { row: Record<string, unknown>; column: ColumnDef }) {
  const value = getPath(row, column.path);
  if (value === null || value === undefined || value === "") return <span className="text-muted-foreground">—</span>;
  switch (column.format) {
    case "boolean":
      return value ? <Badge variant="success">Sí</Badge> : <Badge variant="secondary">No</Badge>;
    case "enum":
      return <span>{column.labels?.[String(value)] ?? String(value)}</span>;
    case "enumList":
      return (
        <div className="flex flex-wrap gap-1">
          {(value as string[]).map((v) => (
            <Badge key={v} variant="outline">
              {column.labels?.[v] ?? v}
            </Badge>
          ))}
        </div>
      );
    case "color":
      return (
        <span className="inline-flex items-center gap-2">
          <span className="size-5 rounded border" style={{ backgroundColor: String(value) }} aria-hidden />
          <span className="font-mono text-xs">{String(value)}</span>
        </span>
      );
    case "date":
      return <span>{ymd(value as Date)}</span>;
    case "masked":
      // SEC-013: en listas solo los últimos 4; el valor completo solo al editar
      return <span className="font-mono text-xs">{maskTail(String(value))}</span>;
    case "expiry": {
      const d = value as Date;
      const state = expiryState(d);
      return (
        <span className="inline-flex items-center gap-2">
          {ymd(d)}
          {state === "expired" && <Badge variant="destructive">Vencido</Badge>}
          {state === "soon" && <Badge variant="warning">Por vencer</Badge>}
        </span>
      );
    }
    default:
      return <span>{String(value)}</span>;
  }
}
