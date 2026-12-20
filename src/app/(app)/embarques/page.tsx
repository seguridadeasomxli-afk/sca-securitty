import Link from "next/link";
import { PowerOff } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { LiveRefresh } from "@/components/app/live-refresh";
import { buttonVariants } from "@/components/ui/button";
import { can, requirePagePermission } from "@/lib/auth/session";
import { sitesWithAction } from "@/lib/modules/guards";
import { shippingBoard, shippingSites } from "@/lib/pension/shipping";
import { cn } from "@/lib/utils";
import { ShippingBoardView } from "./shipping-board";

export const metadata = { title: "Monitor de embarques" };
export const dynamic = "force-dynamic";

export default async function EmbarquesPage({ searchParams }: { searchParams: Promise<{ sitio?: string }> }) {
  const user = await requirePagePermission("shipping.view");
  const { sitio } = await searchParams;
  const { available, selected } = await shippingSites(user, sitio);
  if (!selected) {
    return (
      <div className="mx-auto max-w-2xl space-y-6" data-testid="module-off">
        <PageHeader title="Monitor de embarques" />
        <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-10 text-center">
          <PowerOff className="size-12 text-muted-foreground" />
          <p className="text-muted-foreground">Las llamadas a andén no están activas en tus sitios. Las activa el responsable de seguridad en Módulos y acciones.</p>
        </div>
      </div>
    );
  }
  const canRequest = can(user, "dockcall.request") && (await sitesWithAction(user, [selected.id], "dock_calls.request")).length > 0;
  const board = await shippingBoard(selected.id);
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title="Monitor de embarques" description={`${selected.name} · patio pensión, unidades en planta y andenes`} />
        <div className="flex flex-wrap items-center gap-2">
          <LiveRefresh siteId={selected.id} entityTypes={["PensionStay", "DockCall", "CargoAccess"]} />
          {available.length > 1 &&
            available.map((s) => (
              <Link key={s.id} href={`/embarques?sitio=${s.id}`} className={cn(buttonVariants({ variant: s.id === selected.id ? "default" : "outline", size: "sm" }))}>
                {s.name}
              </Link>
            ))}
        </div>
      </div>
      <ShippingBoardView board={board} canRequest={canRequest} />
    </div>
  );
}
