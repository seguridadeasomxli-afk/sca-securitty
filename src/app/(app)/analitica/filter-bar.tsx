import Link from "next/link";
import { FileDown, FileSpreadsheet, RotateCcw } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { filterQuery, type AnalyticsFilter } from "@/lib/analytics/filters";
import { PERSON_TYPE, VEHICLE_CATEGORY } from "@/lib/labels";

interface Options {
  checkpoints: { id: string; name: string }[];
  shifts: string[];
  companies: { id: string; name: string }[];
  operations: { id: string; name: string }[];
}

/** Filtros del dashboard en una fila (formulario GET: la URL es compartible). */
export function FilterBar({
  action,
  filter,
  sites,
  options,
  exportBase,
  canExport,
  hidden = {},
}: {
  action: string;
  filter: AnalyticsFilter;
  sites: { id: string; name: string }[];
  options: Options;
  exportBase?: string;
  canExport: boolean;
  hidden?: Record<string, string | number | undefined>;
}) {
  const q = filterQuery(filter);
  return (
    <form action={action} className="space-y-2 rounded-lg border bg-card p-3 print:hidden" data-testid="filters">
      {Object.entries(hidden).map(([k, v]) => (v !== undefined ? <input key={k} type="hidden" name={k} value={String(v)} /> : null))}
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <NativeSelect name="sitio" defaultValue={filter.sitio ?? ""} aria-label="Sitio">
          <option value="">Todos mis sitios</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="caseta" defaultValue={filter.caseta ?? ""} aria-label="Caseta">
          <option value="">Todas las casetas</option>
          {options.checkpoints.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        <Input type="date" name="desde" defaultValue={filter.desde} aria-label="Desde" />
        <Input type="date" name="hasta" defaultValue={filter.hasta} aria-label="Hasta" />
        <NativeSelect name="turno" defaultValue={filter.turno ?? ""} aria-label="Turno">
          <option value="">Todos los turnos</option>
          {options.shifts.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="gran" defaultValue={filter.gran} aria-label="Agrupar tendencia">
          <option value="day">Tendencia diaria</option>
          <option value="week">Tendencia semanal</option>
          <option value="month">Tendencia mensual</option>
        </NativeSelect>
        <NativeSelect name="tipo" defaultValue={filter.tipo ?? ""} aria-label="Tipo de persona">
          <option value="">Todo tipo de persona</option>
          {Object.entries(PERSON_TYPE).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="vehiculo" defaultValue={filter.vehiculo ?? ""} aria-label="Tipo de vehículo">
          <option value="">Todo tipo de vehículo</option>
          {Object.entries(VEHICLE_CATEGORY)
            .filter(([k]) => k !== "TRACTOR")
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </NativeSelect>
        <NativeSelect name="empresa" defaultValue={filter.empresa ?? ""} aria-label="Empresa" className="lg:col-span-2">
          <option value="">Todas las empresas</option>
          {options.companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="operacion" defaultValue={filter.operacion ?? ""} aria-label="Operación">
          <option value="">Toda operación</option>
          {options.operations.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </NativeSelect>
        <div className="flex gap-2">
          <Button type="submit" className="flex-1">
            Aplicar
          </Button>
          <Link href={action + (hidden.vista ? `?vista=${hidden.vista}` : "")} className={buttonVariants({ variant: "outline", size: "icon" })} aria-label="Limpiar filtros" title="Limpiar filtros">
            <RotateCcw />
          </Link>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Fechas y horas en la zona horaria de cada sitio. Los filtros que no aplican a un conjunto (p. ej. tipo de vehículo en personas) se ignoran en él.</span>
        {canExport && exportBase && (
          <span className="flex gap-2">
            <a href={`${exportBase}?formato=xlsx&${q}`} className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="export-xlsx">
              <FileSpreadsheet /> Excel
            </a>
            <a href={`${exportBase}?formato=pdf&${q}`} className={buttonVariants({ variant: "outline", size: "sm" })} data-testid="export-pdf">
              <FileDown /> PDF
            </a>
          </span>
        )}
      </div>
    </form>
  );
}

