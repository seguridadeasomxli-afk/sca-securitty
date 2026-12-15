import "server-only";
import { prisma } from "@/lib/db";
import { PERSON_TYPE, VEHICLE_CATEGORY } from "@/lib/labels";
import { drillChips, type AnalyticsFilter } from "./filters";

/** Descripción legible de un filtro (para encabezados de Excel/PDF y correos). */
export async function describeFilter(f: AnalyticsFilter, siteIds: string[]): Promise<{ label: string; value: string }[]> {
  const [sites, cp, co, op, guard] = await Promise.all([
    prisma.site.findMany({ where: { id: { in: siteIds } }, select: { name: true }, orderBy: { name: "asc" } }),
    f.caseta ? prisma.checkpoint.findUnique({ where: { id: f.caseta }, select: { name: true } }) : null,
    f.empresa ? prisma.company.findUnique({ where: { id: f.empresa }, select: { legalName: true } }) : null,
    f.operacion ? prisma.operationType.findUnique({ where: { id: f.operacion }, select: { name: true } }) : null,
    f.guardia ? prisma.user.findUnique({ where: { id: f.guardia }, select: { name: true } }) : null,
  ]);
  const out = [
    { label: "Periodo", value: `${f.desde} a ${f.hasta}` },
    { label: "Sitios", value: sites.map((s) => s.name).join(", ") || "—" },
  ];
  if (cp) out.push({ label: "Caseta", value: cp.name });
  if (f.turno) out.push({ label: "Turno", value: f.turno });
  if (f.tipo) out.push({ label: "Tipo de persona", value: PERSON_TYPE[f.tipo] ?? f.tipo });
  if (f.vehiculo) out.push({ label: "Tipo de vehículo", value: VEHICLE_CATEGORY[f.vehiculo] ?? f.vehiculo });
  if (co) out.push({ label: "Empresa", value: co.legalName });
  if (op) out.push({ label: "Operación", value: op.name });
  for (const c of drillChips(f)) out.push({ label: "Filtro", value: c.key === "guardia" && guard ? `Registrado por ${guard.name}` : c.label });
  return out;
}
