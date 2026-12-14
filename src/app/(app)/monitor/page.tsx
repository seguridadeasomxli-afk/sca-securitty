import { redirect } from "next/navigation";
import { can, requirePagePermission } from "@/lib/auth/session";
import { monitorSnapshot } from "@/lib/monitor/queries";
import { monitorSites } from "@/lib/monitor/scope";
import { MonitorBoard } from "./monitor-board";

export const metadata = { title: "Monitor en vivo" };
export const dynamic = "force-dynamic";

export default async function MonitorPage({ searchParams }: { searchParams: Promise<{ sitio?: string }> }) {
  const user = await requirePagePermission("monitor.view");
  const { sitio } = await searchParams;
  const { available, selected, multi } = await monitorSites(user, sitio);
  if (!selected.length) redirect("/sin-acceso");
  const snapshot = await monitorSnapshot(selected);
  const key = selected.length > 1 ? "todos" : selected[0]!;
  return (
    <MonitorBoard
      initial={snapshot}
      siteKey={key}
      sites={available.map((s) => ({ id: s.id, name: s.name }))}
      multi={multi}
      canManage={can(user, "alerts.manage")}
      canMuster={can(user, "muster.run")}
    />
  );
}
