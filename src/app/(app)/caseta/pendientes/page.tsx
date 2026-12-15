import { PageHeader } from "@/components/app/page-header";
import { requirePagePermission } from "@/lib/auth/session";
import { PendingQueue } from "./pending-queue";

export const metadata = { title: "Pendientes de sincronizar" };

export default async function PendientesPage() {
  await requirePagePermission("access.entry.create");
  return (
    <>
      <PageHeader
        title="Pendientes de sincronizar"
        description="Registros capturados sin conexión en esta tableta. Se envían solos al reconectar; los que no se pudieron aplicar requieren tu revisión."
      />
      <PendingQueue />
    </>
  );
}
