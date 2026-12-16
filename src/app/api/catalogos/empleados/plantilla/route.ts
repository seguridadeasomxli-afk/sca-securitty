import ExcelJS from "exceljs";
import { requirePermission, ForbiddenError } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { EMPLOYEE_IMPORT_COLUMNS } from "@/lib/import/employees";
import { deniedText } from "@/lib/security/anomalies";

export const runtime = "nodejs";

export async function GET() {
  try {
    await requirePermission("employees.import");
  } catch (e) {
    if (e instanceof ForbiddenError) return deniedText(403, e.message);
    throw e;
  }
  const [sites, levels] = await Promise.all([
    prisma.site.findMany({ where: { deletedAt: null }, select: { code: true, name: true }, orderBy: { code: "asc" } }),
    prisma.accessLevel.findMany({ where: { active: true }, select: { name: true }, orderBy: { name: "asc" } }),
  ]);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Empleados");
  ws.addRow([...EMPLOYEE_IMPORT_COLUMNS]);
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((c) => (c.width = 22));
  ws.addRow(["EMP-0001", "Nombre Apellido Apellido", "Analista", "Logística", sites[0]?.code ?? "MXL", "QR-EMP-0001", levels[0]?.name ?? "", "correo@empresa.mx", "6861234567", "Activo"]);
  const help = wb.addWorksheet("Catálogos");
  help.addRow(["Claves de sitio", "Sitio", "", "Niveles de acceso"]);
  help.getRow(1).font = { bold: true };
  const n = Math.max(sites.length, levels.length);
  for (let i = 0; i < n; i++) help.addRow([sites[i]?.code ?? "", sites[i]?.name ?? "", "", levels[i]?.name ?? ""]);
  help.columns.forEach((c) => (c.width = 26));
  const buffer = await wb.xlsx.writeBuffer();
  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="plantilla_empleados.xlsx"',
    },
  });
}
