import "server-only";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { prisma } from "@/lib/db";
import type { CurrentUser } from "@/lib/auth/session";
import { MODULE_BY_KEY, MODULE_DEFS } from "./registry";
import { describeBlock, resolveAll } from "./resolve";
import { currentSettings } from "./service";
import { LEVEL_NAME } from "./admin";

/** Reporte "configuración vigente": estado efectivo por caseta + ajustes explícitos (C4). */
export interface ConfigReport {
  checkpoints: { site: string; checkpoint: string; states: { key: string; on: boolean; why: string }[] }[];
  settings: { module: string; key: string; level: string; target: string; state: string; validity: string; schedule: string; reason: string }[];
}

export async function configReport(user: CurrentUser, now = new Date()): Promise<ConfigReport> {
  const siteWhere = user.siteIds ? { id: { in: user.siteIds } } : {};
  const [settings, cps, sites, roles, users, orgs] = await Promise.all([
    currentSettings(),
    prisma.checkpoint.findMany({
      where: { deletedAt: null, site: { deletedAt: null, ...siteWhere } },
      select: { id: true, name: true, siteId: true, site: { select: { name: true, code: true, organizationId: true, timezone: true } } },
      orderBy: [{ site: { name: "asc" } }, { name: "asc" }],
    }),
    prisma.site.findMany({ select: { id: true, name: true } }),
    prisma.role.findMany({ select: { id: true, name: true } }),
    prisma.user.findMany({ select: { id: true, name: true } }),
    prisma.organization.findMany({ select: { id: true, name: true } }),
  ]);
  const names = new Map<string, string>([...sites, ...roles, ...users, ...orgs].map((x) => [x.id, x.name]));
  for (const c of cps) names.set(c.id, `${c.site.code} · ${c.name}`);
  const allowedSites = new Set(cps.map((c) => c.siteId));
  const cpSite = new Map(cps.map((c) => [c.id, c.siteId]));
  const visible = settings.filter((s) => {
    if (!user.siteIds) return true;
    if (s.level === "SITE") return allowedSites.has(s.targetId);
    if (s.level === "CHECKPOINT") return cpSite.has(s.targetId);
    return s.level === "PLATFORM" || s.level === "ORGANIZATION";
  });
  return {
    checkpoints: cps.map((c) => {
      const map = resolveAll(settings, { organizationId: c.site.organizationId, siteId: c.siteId, checkpointId: c.id, roleId: null, userId: null, timeZone: c.site.timezone, at: now, permissions: null });
      return {
        site: c.site.name,
        checkpoint: c.name,
        states: MODULE_DEFS.map((d) => {
          const r = map.get(d.key)!;
          return { key: d.key, on: r.enabled, why: r.enabled ? "" : describeBlock(r) };
        }),
      };
    }),
    settings: visible
      .sort((a, b) => a.moduleKey.localeCompare(b.moduleKey) || a.level.localeCompare(b.level))
      .map((s) => ({
        module: MODULE_BY_KEY.get(s.moduleKey)?.name ?? s.moduleKey,
        key: s.moduleKey,
        level: LEVEL_NAME[s.level],
        target: s.level === "PLATFORM" ? "Plataforma" : (names.get(s.targetId) ?? s.targetId),
        state: s.state === "ACTIVE" ? "Activo" : "Inactivo",
        validity: [s.validFrom && `desde ${s.validFrom.toISOString().slice(0, 16).replace("T", " ")} UTC`, s.validUntil && `hasta ${s.validUntil.toISOString().slice(0, 16).replace("T", " ")} UTC`].filter(Boolean).join(" ") || "",
        schedule: (s.schedule ?? []).map((w) => `${w.days.join(",")} ${w.from}–${w.to}`).join("; "),
        reason: s.reason ?? "",
      })),
  };
}

export async function configReportXlsx(r: ConfigReport, meta: { generatedAt: string; generatedBy: string }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SCA";
  const ws = wb.addWorksheet("Vigente por caseta");
  ws.addRow([`Configuración vigente · generado ${meta.generatedAt} por ${meta.generatedBy}`]).font = { bold: true };
  ws.addRow([]);
  const head = ws.addRow(["Módulo", "Clave", ...r.checkpoints.map((c) => `${c.site} · ${c.checkpoint}`)]);
  head.font = { bold: true };
  for (const d of MODULE_DEFS) {
    const row = ws.addRow([`${"  ".repeat(d.key.split(".").length - 1)}${d.name}`, d.key, ...r.checkpoints.map((c) => (c.states.find((s) => s.key === d.key)?.on ? "Activo" : "Inactivo"))]);
    row.eachCell((cell, i) => {
      if (i > 2) cell.font = { color: { argb: cell.value === "Activo" ? "FF15803D" : "FFB91C1C" } };
    });
  }
  ws.getColumn(1).width = 34;
  ws.getColumn(2).width = 28;
  const ws2 = wb.addWorksheet("Ajustes explícitos");
  ws2.addRow(["Módulo", "Clave", "Nivel", "Objetivo", "Estado", "Vigencia", "Horario", "Motivo"]).font = { bold: true };
  for (const s of r.settings) ws2.addRow([s.module, s.key, s.level, s.target, s.state, s.validity, s.schedule, s.reason]);
  ws2.columns.forEach((c) => (c.width = 22));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function configReportPdf(r: ConfigReport, meta: { generatedAt: string; generatedBy: string }): Promise<Buffer> {
  const doc = new PDFDocument({ size: "LETTER", margin: 36, info: { Title: "Configuración vigente" } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  doc.font("Helvetica-Bold").fontSize(16).text("Configuración vigente de módulos");
  doc.font("Helvetica").fontSize(9).fillColor("#444").text(`Generado ${meta.generatedAt} por ${meta.generatedBy}`);
  doc.moveDown().fillColor("#000");
  doc.font("Helvetica-Bold").fontSize(11).text("Ajustes explícitos");
  doc.font("Helvetica").fontSize(8);
  if (!r.settings.length) doc.text("Ninguno: todo opera con los valores del registro (todo activo).");
  for (const s of r.settings) doc.text(`• ${s.module} (${s.key}) — ${s.level}: ${s.target} → ${s.state}${s.validity ? ` · ${s.validity}` : ""}${s.schedule ? ` · horario ${s.schedule}` : ""}${s.reason ? ` · ${s.reason}` : ""}`);
  doc.moveDown();
  doc.font("Helvetica-Bold").fontSize(11).text("Módulos inactivos por caseta");
  for (const c of r.checkpoints) {
    const off = c.states.filter((s) => !s.on);
    doc.font("Helvetica-Bold").fontSize(9).text(`${c.site} · ${c.checkpoint}`, { continued: false });
    doc.font("Helvetica").fontSize(8).text(off.length ? off.map((s) => `${MODULE_BY_KEY.get(s.key)?.name ?? s.key}`).join(", ") : "Todo activo.");
    doc.moveDown(0.3);
  }
  doc.end();
  return done;
}
