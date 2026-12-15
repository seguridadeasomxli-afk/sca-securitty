"use client";
import Link from "next/link";
import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import type { EChartsCoreOption } from "echarts/core";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EChart } from "@/components/app/echart";
import { filterQuery, fmtMinutes, periodRange, type AnalyticsFilter, type DetailView } from "@/lib/analytics/filters";
import type { DashboardData } from "@/lib/analytics/queries";
import { DOCUMENT_TYPE } from "@/lib/labels";
import { cn } from "@/lib/utils";

// Paleta categórica validada (orden fijo) y rampa secuencial azul; pasos claro/oscuro.
const SERIES = {
  light: ["#257de0", "#f47230", "#00b894", "#f2a600"],
  dark: ["#338ced", "#e76624", "#00a888", "#d28e05"],
};
const SEQ = {
  light: ["#eef5fe", "#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"],
  dark: ["#1e2633", "#0e3d7e", "#1757ac", "#2370cd", "#257de0", "#519ced", "#84b9f3", "#cce3fd"],
};
const DAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const DOW_ORDER = [1, 2, 3, 4, 5, 6, 0];
const nf = new Intl.NumberFormat("es-MX");

const fmtMin = fmtMinutes;

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

export function DashboardView({ data, filter }: { data: DashboardData; filter: AnalyticsFilter }) {
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const mode = resolvedTheme === "dark" ? "dark" : "light";
  const col = SERIES[mode];
  const text = mode === "dark" ? "#9c9c9c" : "#666666";
  const grid = mode === "dark" ? "#2a2a2a" : "#ececec";
  const ring = mode === "dark" ? "#0b0f17" : "#ffffff";

  const drill = (vista: DetailView, patch: Partial<Record<keyof AnalyticsFilter, string | number | undefined>> = {}) =>
    `/analitica/detalle?vista=${vista}&${filterQuery(filter, patch)}`;
  const go = (href: string) => router.push(href);

  const axis = useMemo(
    () => ({
      axisLine: { lineStyle: { color: grid } },
      axisTick: { show: false },
      axisLabel: { color: text, fontSize: 11 },
      splitLine: { lineStyle: { color: grid } },
    }),
    [grid, text],
  );
  const tooltip = { trigger: "axis", axisPointer: { type: "line" }, confine: true };
  const legend = { top: 0, textStyle: { color: text }, icon: "roundRect", itemWidth: 12, itemHeight: 12 };
  const bar = (color: string, extra: object = {}) => ({
    type: "bar",
    barMaxWidth: 22,
    itemStyle: { color, borderRadius: [4, 4, 0, 0], borderColor: ring, borderWidth: 1 },
    emphasis: { focus: "series" },
    ...extra,
  });
  const hbar = (color: string) => ({ ...bar(color), itemStyle: { color, borderRadius: [0, 4, 4, 0] } });

  const trendOption = useMemo<EChartsCoreOption>(() => {
    const names = ["Entradas de personas", "Salidas de personas", "Unidades de carga", "Vehículos ligeros"];
    const keys = ["entries", "exits", "cargo", "vehicles"] as const;
    return {
      color: col,
      tooltip,
      legend,
      grid: { left: 48, right: 16, top: 36, bottom: 28 },
      xAxis: { type: "category", data: data.trend.map((t) => t.period), ...axis, splitLine: { show: false } },
      yAxis: { type: "value", ...axis },
      series: keys.map((k, i) => ({
        name: names[i],
        type: "line",
        smooth: false,
        showSymbol: data.trend.length < 40,
        symbolSize: 8,
        lineStyle: { width: 2 },
        data: data.trend.map((t) => t[k]),
      })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.trend, mode]);

  const heatOption = useMemo<EChartsCoreOption>(() => {
    const max = Math.max(1, ...data.heatmap.map((h) => h.count));
    return {
      tooltip: {
        position: "top",
        formatter: (p: { value: [number, number, number] }) => `${DAYS[DOW_ORDER[p.value[1]]!]} ${p.value[0]}:00 – ${p.value[0]}:59<br/><b>${nf.format(p.value[2])}</b> entradas`,
      },
      grid: { left: 44, right: 12, top: 8, bottom: 56 },
      xAxis: { type: "category", data: Array.from({ length: 24 }, (_, h) => String(h)), ...axis, splitArea: { show: false } },
      yAxis: { type: "category", data: DOW_ORDER.map((d) => DAYS[d]), inverse: true, ...axis },
      visualMap: { min: 0, max, calculable: false, orient: "horizontal", left: "center", bottom: 0, itemHeight: 120, inRange: { color: SEQ[mode] }, textStyle: { color: text } },
      series: [
        {
          type: "heatmap",
          data: data.heatmap.map((h) => [h.hour, DOW_ORDER.indexOf(h.dow), h.count]),
          itemStyle: { borderColor: ring, borderWidth: 2, borderRadius: 3 },
          emphasis: { itemStyle: { borderColor: text } },
        },
      ],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.heatmap, mode]);

  const groupBars = (cats: string[], series: { name: string; data: number[] }[], horizontal = false, labelWidth = 220): EChartsCoreOption => ({
    color: col,
    tooltip: { ...tooltip, axisPointer: { type: "shadow" } },
    legend: series.length > 1 ? legend : undefined,
    grid: horizontal ? { left: 8, right: 24, top: series.length > 1 ? 36 : 8, bottom: 8, containLabel: true } : { left: 48, right: 16, top: series.length > 1 ? 36 : 12, bottom: 28 },
    xAxis: horizontal
      ? { type: "value", splitNumber: 4, ...axis, axisLabel: { ...axis.axisLabel, hideOverlap: true } }
      : { type: "category", data: cats, ...axis, splitLine: { show: false }, axisLabel: { ...axis.axisLabel, interval: 0, width: 64, overflow: "break" } },
    yAxis: horizontal ? { type: "category", data: cats, inverse: true, ...axis, axisLabel: { color: text, fontSize: 11, width: labelWidth, overflow: "truncate" } } : { type: "value", ...axis },
    series: series.map((s, i) => ({ ...(horizontal ? hbar(col[i]!) : bar(col[i]!)), name: s.name, data: s.data })),
  });

  const k = data.kpis;
  const tiles: { label: string; value: string; href?: string; hint?: string }[] = [
    { label: "Accesos de personas", value: nf.format(k.accesses), href: drill("personas") },
    { label: "Personas únicas", value: nf.format(k.uniquePersons), href: drill("personas") },
    { label: "Visitantes", value: nf.format(k.visitors), href: drill("personas", { tipo: "VISITOR" }) },
    { label: "Contratistas", value: nf.format(k.contractors), href: drill("personas", { tipo: "CONTRACTOR" }) },
    { label: "Unidades de carga", value: nf.format(k.cargoUnits), href: drill("carga") },
    { label: "Vehículos ligeros", value: nf.format(k.lightVehicles), href: drill("vehiculos") },
    { label: "Permanencia promedio", value: fmtMin(k.avgStayMin), hint: "Personas con salida registrada" },
    { label: "Tiempo promedio en patio", value: fmtMin(k.avgYardMin), hint: "Remolques que ya salieron" },
    { label: "Alertas generadas", value: nf.format(k.alerts), href: drill("alertas") },
    { label: "Alertas atendidas", value: `${nf.format(k.alertsAttended)} (${pct(k.alertsAttended, k.alerts)})`, href: drill("alertas", { atendida: "si" }) },
    { label: "Gafetes no devueltos", value: nf.format(k.badgesNotReturned), href: drill("personas", { gafete: "no" }) },
    { label: "Discrepancias de sellos", value: nf.format(k.sealDiscrepancies), href: drill("alertas", { alerta: "SEAL_MISMATCH" }) },
    { label: "Rechazos de acceso", value: nf.format(k.rejections), href: drill("personas", { estatus: "DENIED" }), hint: "Personas, vehículos y carga" },
  ];

  const empty = (n: number) => n === 0 && <p className="py-12 text-center text-sm text-muted-foreground">Sin datos con estos filtros.</p>;

  return (
    <div className="space-y-6" data-testid="dashboard">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-7">
        {tiles.map((t) => {
          const inner = (
            <>
              <p className="text-xs text-muted-foreground">{t.label}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{t.value}</p>
              {t.hint && <p className="mt-0.5 text-[11px] text-muted-foreground">{t.hint}</p>}
            </>
          );
          return t.href ? (
            <Link key={t.label} href={t.href} className="rounded-lg border bg-card p-3 transition-colors hover:border-primary" data-testid="kpi">
              {inner}
            </Link>
          ) : (
            <div key={t.label} className="rounded-lg border bg-card p-3" data-testid="kpi">
              {inner}
            </div>
          );
        })}
      </div>

      <ChartCard title={`Tendencia de entradas y salidas (${filter.gran === "day" ? "diaria" : filter.gran === "week" ? "semanal" : "mensual"})`} hint="Clic en un punto para ver los registros de ese periodo.">
        {empty(data.trend.length) || (
          <EChart
            label="Tendencia de entradas y salidas"
            option={trendOption}
            onClick={(p) => {
              const r = periodRange(data.trend[p.dataIndex]!.period, filter.gran);
              const vista: DetailView = p.seriesIndex === 2 ? "carga" : p.seriesIndex === 3 ? "vehiculos" : "personas";
              go(drill(vista, r));
            }}
          />
        )}
        <DataTable
          head={["Periodo", "Entradas", "Salidas", "Carga", "Vehículos"]}
          rows={data.trend.map((t) => [t.period, t.entries, t.exits, t.cargo, t.vehicles])}
        />
      </ChartCard>

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard title="Mapa de calor: entradas por día y hora" hint="Hora local de cada sitio. Clic en una celda para ver esos registros.">
          {empty(data.heatmap.length) || (
            <EChart label="Mapa de calor de entradas por día de la semana y hora" option={heatOption} height={300} onClick={(p) => {
              const v = p.value as [number, number, number];
              go(drill("personas", { hora: v[0], dia: DOW_ORDER[v[1]] }));
            }} />
          )}
        </ChartCard>
        <ChartCard title="Comparativo entre sitios" hint="Clic en una barra para ver los registros del sitio.">
          <EChart
            label="Comparativo de accesos entre sitios"
            option={groupBars(
              data.bySite.map((s) => s.name),
              [
                { name: "Personas", data: data.bySite.map((s) => s.persons) },
                { name: "Vehículos ligeros", data: data.bySite.map((s) => s.vehicles) },
                { name: "Carga", data: data.bySite.map((s) => s.cargo) },
              ],
            )}
            onClick={(p) => go(drill(p.seriesIndex === 2 ? "carga" : p.seriesIndex === 1 ? "vehiculos" : "personas", { sitio: data.bySite[p.dataIndex]!.id, caseta: undefined }))}
          />
          <DataTable head={["Sitio", "Personas", "Vehículos", "Carga"]} rows={data.bySite.map((s) => [s.name, s.persons, s.vehicles, s.cargo])} />
        </ChartCard>
      </div>

      <ChartCard title="Comparativo entre casetas" hint="Entradas registradas en cada caseta. Clic para ver el detalle.">
        {empty(data.byCheckpoint.length) || (
          <EChart
            label="Comparativo de entradas por caseta"
            height={Math.max(200, data.byCheckpoint.length * 34 + 50)}
            option={groupBars(
              data.byCheckpoint.map((c) => `${c.site} · ${c.name}`),
              [
                { name: "Personas", data: data.byCheckpoint.map((c) => c.persons) },
                { name: "Vehículos ligeros", data: data.byCheckpoint.map((c) => c.vehicles) },
                { name: "Carga", data: data.byCheckpoint.map((c) => c.cargo) },
              ],
              true,
            )}
            onClick={(p) => go(drill(p.seriesIndex === 2 ? "carga" : p.seriesIndex === 1 ? "vehiculos" : "personas", { caseta: data.byCheckpoint[p.dataIndex]!.id }))}
          />
        )}
      </ChartCard>

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard title="Top empresas por volumen de accesos" hint="Personas de la empresa (incluye choferes de transportistas).">
          {empty(data.topCompaniesVolume.length) || (
            <EChart
              label="Top empresas por volumen"
              height={Math.max(200, data.topCompaniesVolume.length * 30 + 20)}
              option={groupBars(data.topCompaniesVolume.map((c) => c.name), [{ name: "Accesos", data: data.topCompaniesVolume.map((c) => c.count) }], true)}
              onClick={(p) => go(drill("personas", { empresa: data.topCompaniesVolume[p.dataIndex]!.id }))}
            />
          )}
        </ChartCard>
        <ChartCard title="Top empresas por tiempo de permanencia" hint="Promedio en horas; empresas con al menos 5 visitas cerradas.">
          {empty(data.topCompaniesStay.length) || (
            <EChart
              label="Top empresas por permanencia promedio"
              height={Math.max(200, data.topCompaniesStay.length * 30 + 20)}
              option={{
                ...groupBars(data.topCompaniesStay.map((c) => c.name), [{ name: "Horas promedio", data: data.topCompaniesStay.map((c) => Math.round((c.avgMin / 60) * 10) / 10) }], true),
              }}
              onClick={(p) => go(drill("personas", { empresa: data.topCompaniesStay[p.dataIndex]!.id }))}
            />
          )}
          <DataTable head={["Empresa", "Promedio", "Visitas"]} rows={data.topCompaniesStay.map((c) => [c.name, fmtMin(c.avgMin), c.count])} />
        </ChartCard>
      </div>

      <h2 className="pt-2 text-lg font-semibold">Operaciones de carga</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Tiempo de ciclo promedio" value={fmtMin(data.cycle.totalMin)} hint={`${nf.format(data.cycle.units)} unidades con andén`} />
        <Stat label="Entrada → andén" value={fmtMin(data.cycle.toDockMin)} />
        <Stat label="En andén" value={fmtMin(data.cycle.atDockMin)} />
        <Stat label="Andén → salida" value={fmtMin(data.cycle.toExitMin)} />
        <Stat label="Tiempo promedio en patio" value={fmtMin(k.avgYardMin)} />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <ChartCard title="Por tipo de operación">
          {empty(data.cargoByOperation.length) || (
            <EChart label="Unidades por tipo de operación" height={240} option={groupBars(data.cargoByOperation.map((o) => o.name), [{ name: "Unidades", data: data.cargoByOperation.map((o) => o.count) }])} onClick={(p) => go(drill("carga", { operacion: data.cargoByOperation[p.dataIndex]!.id }))} />
          )}
        </ChartCard>
        <ChartCard title="Por movimiento">
          {empty(data.cargoByMovement.length) || (
            <EChart label="Unidades por movimiento" height={240} option={groupBars(data.cargoByMovement.map((o) => o.name), [{ name: "Unidades", data: data.cargoByMovement.map((o) => o.count) }])} onClick={(p) => go(drill("carga", { mov: data.cargoByMovement[p.dataIndex]!.code }))} />
          )}
        </ChartCard>
        <ChartCard title="Unidades por transportista (top 10)">
          {empty(data.cargoByCarrier.length) || (
            <EChart
              label="Unidades por transportista"
              height={Math.max(240, data.cargoByCarrier.length * 26 + 20)}
              option={groupBars(data.cargoByCarrier.map((o) => o.name), [{ name: "Unidades", data: data.cargoByCarrier.map((o) => o.count) }], true, 130)}
              onClick={(p) => {
                const id = data.cargoByCarrier[p.dataIndex]!.id;
                if (id) go(drill("carga", { empresa: id }));
              }}
            />
          )}
        </ChartCard>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <ChartCard title="Distribución de permanencia" hint="Personas con salida registrada. Clic en una barra para ver los registros.">
          <EChart
            label="Histograma de permanencia"
            option={groupBars(data.stayHistogram.map((b) => b.label), [{ name: "Registros", data: data.stayHistogram.map((b) => b.count) }])}
            onClick={(p) => {
              const b = data.stayHistogram[p.dataIndex]!;
              go(drill("personas", { estMin: b.min, estMax: b.max }));
            }}
          />
          <p className="text-sm">
            Casos de sobreestancia: <Link className="font-semibold text-primary hover:underline" href={drill("alertas", { alerta: "OVERSTAY" })}>{nf.format(data.overstay.count)}</Link>{" "}
            <span className="text-muted-foreground">({nf.format(data.overstay.high)} con el límite excedido)</span>
          </p>
        </ChartCard>
        <ChartCard title="Productividad por caseta" hint="Entradas y salidas registradas (personas, vehículos y carga).">
          {empty(data.productivityCheckpoint.length) || (
            <EChart
              label="Registros por caseta"
              height={Math.max(220, data.productivityCheckpoint.length * 30 + 20)}
              option={groupBars(data.productivityCheckpoint.map((c) => `${c.site} · ${c.name}`), [{ name: "Registros", data: data.productivityCheckpoint.map((c) => c.count) }], true)}
              onClick={(p) => go(drill("personas", { caseta: data.productivityCheckpoint[p.dataIndex]!.id }))}
            />
          )}
        </ChartCard>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Productividad por guardia</CardTitle>
            <p className="text-xs text-muted-foreground">Registros (entradas y salidas) por turno trabajado.</p>
          </CardHeader>
          <CardContent>
            <table className="w-full text-sm" data-testid="guards">
              <thead className="text-left text-muted-foreground">
                <tr>
                  <th className="py-1 font-medium">Guardia</th>
                  <th className="py-1 text-right font-medium">Registros</th>
                  <th className="py-1 text-right font-medium">Turnos</th>
                  <th className="py-1 text-right font-medium">Por turno</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {data.productivityGuard.map((g) => (
                  <tr key={g.id} className="border-t">
                    <td className="py-1.5">
                      <Link className="text-primary hover:underline" href={drill("personas", { guardia: g.id })}>
                        {g.name}
                      </Link>
                    </td>
                    <td className="py-1.5 text-right">{nf.format(g.count)}</td>
                    <td className="py-1.5 text-right">{g.shifts}</td>
                    <td className="py-1.5 text-right font-semibold">{g.perShift}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.productivityGuard.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Sin registros.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Cumplimiento</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <Progress
              label="Inspecciones de 17 puntos a la entrada"
              done={data.compliance.entryInspections}
              total={data.compliance.cargoEntered}
              href={data.compliance.cargoEntered > data.compliance.entryInspections ? drill("carga", { insp: "sin" }) : undefined}
            />
            <Progress label="Inspecciones a la salida (unidades cargadas)" done={data.compliance.exitInspections} total={data.compliance.loadedExits} />
            <div>
              <p className="font-medium">
                Documentos por vencer (30 días): {data.compliance.docsExpiring} · vencidos recientemente:{" "}
                <span className={data.compliance.docsExpired ? "text-destructive" : ""}>{data.compliance.docsExpired}</span>
              </p>
              <ul className="mt-2 max-h-56 divide-y overflow-y-auto rounded-md border">
                {data.docs.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                    <span className="truncate">
                      {d.owner} · <span className="text-muted-foreground">{DOCUMENT_TYPE[d.type] ?? d.type}</span>
                    </span>
                    <span className={cn("shrink-0 tabular-nums", d.expired ? "font-semibold text-destructive" : "text-muted-foreground")}>
                      {d.expired ? "Venció " : "Vence "}
                      {d.expiresAt.slice(0, 10)}
                    </span>
                  </li>
                ))}
                {data.docs.length === 0 && <li className="px-3 py-4 text-center text-muted-foreground">Sin documentos por vencer.</li>}
              </ul>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function ChartCard({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{title}</CardTitle>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardHeader>
      <CardContent className="space-y-2">{children}</CardContent>
    </Card>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  if (!rows.length) return null;
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Ver tabla</summary>
      <div className="mt-2 max-h-72 overflow-auto rounded-md border">
        <table className="w-full">
          <thead className="sticky top-0 bg-muted text-left">
            <tr>
              {head.map((h, i) => (
                <th key={h} className={cn("px-2 py-1 font-medium", i > 0 && "text-right")}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((r, i) => (
              <tr key={i} className="border-t">
                {r.map((c, j) => (
                  <td key={j} className={cn("px-2 py-1", j > 0 && "text-right")}>
                    {typeof c === "number" ? nf.format(c) : c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-bold tabular-nums">{value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Progress({ label, done, total, href }: { label: string; done: number; total: number; href?: string }) {
  const p = total ? Math.round((done / total) * 100) : 0;
  return (
    <div>
      <div className="flex justify-between">
        <span>{label}</span>
        <span className="tabular-nums">
          {nf.format(done)} / {nf.format(total)} · <b>{total ? `${p}%` : "—"}</b>
        </span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-muted">
        <div className={cn("h-2 rounded-full", p >= 95 ? "bg-success" : p >= 80 ? "bg-warning" : "bg-destructive")} style={{ width: `${p}%` }} />
      </div>
      {href && (
        <Link href={href} className="text-xs text-primary hover:underline">
          Ver unidades sin inspección
        </Link>
      )}
    </div>
  );
}
