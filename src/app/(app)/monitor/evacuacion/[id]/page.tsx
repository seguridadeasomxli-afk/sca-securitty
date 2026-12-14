import { notFound } from "next/navigation";
import { requirePagePermission } from "@/lib/auth/session";
import { musterDetail } from "@/lib/muster/queries";
import { RollCall } from "./roll-call";

export const metadata = { title: "Pase de lista · evacuación" };
export const dynamic = "force-dynamic";

export default async function MusterPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("muster.run");
  const { id } = await params;
  const detail = await musterDetail(id, { photos: true });
  if (!detail) notFound();
  const scope = user.siteIds;
  if (scope && !scope.includes(detail.site.id)) notFound();
  return <RollCall initial={detail} />;
}
