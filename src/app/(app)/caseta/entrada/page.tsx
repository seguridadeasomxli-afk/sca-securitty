import Link from "next/link";
import { ArrowLeft, BadgeCheck, Briefcase, HardHat, Package, QrCode } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { requirePagePermission } from "@/lib/auth/session";
import { ModuleOff } from "@/components/caseta/module-off";
import { casetaContext } from "../config";

export default async function EntradaPage() {
  const user = await requirePagePermission("access.entry.create");
  const { cfg } = await casetaContext(user);
  // Solo los tipos de persona activos en la caseta (configuración de módulos)
  const tiles = [
    { href: "/caseta/entrada/empleado", label: "Empleado", detail: "Escaneo de gafete o número", icon: BadgeCheck, key: "pedestrian.entry.employee" },
    { href: "/caseta/entrada/externo?tipo=VISITOR", label: "Visitante", detail: "Registro completo con foto y firma", icon: Briefcase, key: "pedestrian.entry.visitor" },
    { href: "/caseta/entrada/externo?tipo=CONTRACTOR", label: "Contratista", detail: "Valida documentos (REPSE, IMSS…)", icon: HardHat, key: "pedestrian.entry.contractor" },
    { href: "/caseta/entrada/externo?tipo=SUPPLIER", label: "Proveedor", detail: "Entregas y servicios", icon: Package, key: "pedestrian.entry.supplier" },
  ].filter((t) => cfg.on(t.key));
  if (tiles.length === 0) return <ModuleOff title="Entrada de persona no disponible" reason={cfg.reason("pedestrian.entry.visitor")} />;
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Caseta
        </Link>
        <h1 className="text-2xl font-bold">Entrada de persona</h1>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {tiles.map((t) => (
          <Link key={t.href} href={t.href} className="flex items-center gap-4 rounded-xl border-2 bg-card p-6 transition-colors hover:border-primary">
            <t.icon className="size-12 shrink-0 text-primary" />
            <span>
              <span className="block text-xl font-bold">{t.label}</span>
              <span className="text-sm text-muted-foreground">{t.detail}</span>
            </span>
          </Link>
        ))}
      </div>
      {cfg.on("visits.qr") && <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <QrCode className="size-4" /> ¿El visitante trae QR de cita? Escanéalo desde la pantalla principal de la caseta.
      </p>}
    </div>
  );
}
