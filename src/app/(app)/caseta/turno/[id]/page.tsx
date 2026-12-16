import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import type { HandoverSummary } from "@/lib/shift/service";
import { evidenceUrl } from "@/lib/storage";
import { formatSiteDateTime } from "@/lib/time";
import { PrintButton } from "./print-button";
import { SummaryView } from "../summary-view";
import { siteAllowed } from "@/lib/security/anomalies";

export const metadata = { title: "Entrega de turno" };
export const dynamic = "force-dynamic";

export default async function HandoverDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePagePermission("shift.handover");
  const { id } = await params;
  const h = await prisma.shiftHandover.findUnique({
    where: { id },
    include: {
      checkpoint: { include: { site: true } },
      shift: { select: { name: true } },
      outgoingUser: { select: { id: true, name: true } },
      incomingUser: { select: { id: true, name: true } },
    },
  });
  if (!h || !(await siteAllowed(user, h.checkpoint.siteId, "handover"))) notFound();
  const sigs = await prisma.evidence.findMany({
    where: { entityType: "ShiftHandover", entityId: h.id, kind: "SIGNATURE", purgedAt: null },
    select: { id: true, uploadedById: true },
  });
  const sigFor = (userId: string | undefined) => {
    const e = sigs.find((s) => s.uploadedById === userId);
    return e ? evidenceUrl(e.id, user.id) : null;
  };
  const tz = h.checkpoint.site.timezone;
  const people = [
    { role: "Entrega", name: h.outgoingUser.name, at: h.outgoingSignedAt, sig: sigFor(h.outgoingUser.id) },
    { role: "Recibe", name: h.incomingUser?.name ?? "—", at: h.incomingSignedAt, sig: sigFor(h.incomingUser?.id) },
  ];
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={`Entrega de turno · ${h.checkpoint.name}`}
        description={`${h.checkpoint.site.name} · ${h.shift?.name ?? "Sin turno"} · ${formatSiteDateTime(h.createdAt, tz)}`}
        actions={
          <div className="flex gap-2 print:hidden">
            <PrintButton />
            <Link href="/caseta/turno" className={buttonVariants({ variant: "outline" })}>
              Volver
            </Link>
          </div>
        }
      />
      <SummaryView s={h.summary as unknown as HandoverSummary} tz={tz} />
      {h.notes && (
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm font-semibold">Observaciones</p>
            <p className="whitespace-pre-wrap text-sm">{h.notes}</p>
          </CardContent>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-4">
        {people.map((p) => (
          <Card key={p.role}>
            <CardContent className="space-y-2 pt-6 text-center">
              {p.sig ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.sig} alt={`Firma de ${p.name}`} className="mx-auto h-28 object-contain" />
              ) : (
                <div className="h-28" />
              )}
              <p className="border-t pt-2 font-semibold">{p.name}</p>
              <p className="text-xs text-muted-foreground">
                {p.role}
                {p.at && ` · ${formatSiteDateTime(p.at, tz)}`}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
