"use server";
import ExcelJS from "exceljs";
import { revalidatePath } from "next/cache";
import { writeAudit } from "@/lib/audit";
import { ForbiddenError, requirePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { MAX_IMPORT_ROWS, parseEmployeeRows, type ImportError } from "@/lib/import/employees";

export interface ImportState {
  done?: boolean;
  message?: string;
  created?: number;
  updated?: number;
  errors?: ImportError[];
}

const MAX_BYTES = 5 * 1024 * 1024;
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function importEmployeesAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  let user;
  try {
    user = await requirePermission("employees.import");
  } catch (e) {
    if (e instanceof ForbiddenError) return { message: e.message };
    throw e;
  }
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { message: "Selecciona un archivo .xlsx." };
  if (file.size > MAX_BYTES) return { message: "El archivo excede 5 MB." };
  const buf = Buffer.from(await file.arrayBuffer());
  // Validación por firma: los .xlsx son ZIP (PK\x03\x04); no se confía solo en la extensión
  if (!(buf[0] === 0x50 && buf[1] === 0x4b) || (file.type && file.type !== XLSX_MIME && file.type !== "application/octet-stream")) {
    return { message: "El archivo no es un Excel (.xlsx) válido." };
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    return { message: "No se pudo leer el archivo. Usa la plantilla proporcionada." };
  }
  const ws = wb.worksheets[0];
  if (!ws) return { message: "El archivo no tiene hojas." };
  const rows: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    rows.push(Array.from({ length: 10 }, (_, i) => row.getCell(i + 1).value));
  });
  if (rows.length === 0) return { message: "El archivo no contiene filas de datos." };
  if (rows.length > MAX_IMPORT_ROWS) return { message: `Máximo ${MAX_IMPORT_ROWS} filas por archivo.` };

  const [sites, levels] = await Promise.all([
    prisma.site.findMany({ where: { deletedAt: null, ...(user.siteIds ? { id: { in: user.siteIds } } : {}) }, select: { id: true, code: true } }),
    prisma.accessLevel.findMany({ where: { active: true }, select: { id: true, name: true } }),
  ]);
  const { valid, errors } = parseEmployeeRows(rows, {
    sites: new Map(sites.map((s) => [s.code.toUpperCase(), s.id])),
    accessLevels: new Map(levels.map((l) => [l.name.toLowerCase(), l.id])),
  });

  // Gafetes ya usados por otros empleados
  const existing = await prisma.employee.findMany({
    where: { OR: [{ employeeNumber: { in: valid.map((v) => v.employeeNumber) } }, { badgeCode: { in: valid.map((v) => v.badgeCode) } }] },
    select: { employeeNumber: true, badgeCode: true, siteId: true },
  });
  const byNumber = new Map(existing.map((e) => [e.employeeNumber, e]));
  const badgeOwner = new Map(existing.map((e) => [e.badgeCode, e.employeeNumber]));
  for (const v of valid) {
    const owner = badgeOwner.get(v.badgeCode);
    if (owner && owner !== v.employeeNumber) errors.push({ row: v.row, message: `El gafete ${v.badgeCode} ya pertenece al empleado ${owner}` });
    const prev = byNumber.get(v.employeeNumber);
    if (prev && user.siteIds && !user.siteIds.includes(prev.siteId)) errors.push({ row: v.row, message: "El empleado existe en un sitio fuera de tu alcance" });
  }
  if (errors.length) {
    return { message: `Se encontraron ${errors.length} errores. No se importó nada; corrige el archivo e intenta de nuevo.`, errors: errors.sort((a, b) => a.row - b.row) };
  }

  let created = 0;
  let updated = 0;
  await prisma.$transaction(
    async (tx) => {
      for (const v of valid) {
        const data = { ...v, row: undefined };
        if (byNumber.has(data.employeeNumber)) {
          await tx.employee.update({ where: { employeeNumber: data.employeeNumber }, data: { ...data, deletedAt: null } });
          updated++;
        } else {
          await tx.employee.create({ data });
          created++;
        }
      }
      await writeAudit(
        { userId: user.id, action: "IMPORT", entityType: "Employee", after: { file: file.name, created, updated, employeeNumbers: valid.map((v) => v.employeeNumber) } },
        tx,
      );
    },
    { timeout: 120_000 },
  );
  revalidatePath("/catalogos/empleados");
  return { done: true, created, updated, message: `Importación completa: ${created} altas y ${updated} actualizaciones.` };
}
