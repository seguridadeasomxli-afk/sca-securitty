import Link from "next/link";
import { ArrowLeft, Container, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requirePagePermission } from "@/lib/auth/session";
import { yardInventory } from "@/lib/cargo/queries";
import { TRAILER_TYPE } from "@/lib/labels";
import { formatDuration, formatSiteDateTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { casetaContext } from "../config";
import { ModuleOff } from "@/components/caseta/module-off";
import { YardLocation } from "./yard-location";

export const dynamic = "force-dynamic";

const FILTERS = [
  { key: "", label: "Todos" },
  { key: "cargados", label: "Cargados" },
  { key: "vacios", label: "Vacíos" },
] as const;

export default async function PatioPage({ searchParams }: { searchParams: Promise<{ q?: string; estado?: string }> }) {
  const user = await requirePagePermission("cargo.entry.create");
  const { checkpoint, cfg } = await casetaContext(user);
  if (!cfg.on("cargo.yard")) return <ModuleOff title="Patio no disponible" reason={cfg.reason("cargo.yard")} back="/caseta/carga" />;
  const { q, estado = "" } = await searchParams;
  const loaded = estado === "cargados" ? true : estado === "vacios" ? false : undefined;
  const rows = await yardInventory(checkpoint.siteId, { q, loaded });
  const tz = checkpoint.site.timezone;
  const qs = (e: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (e) p.set("estado", e);
    const s = p.toString();
    return s ? `?${s}` : "";
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/caseta/carga" className={buttonVariants({ variant: "outline", size: "lg" })}>
          <ArrowLeft /> Carga
        </Link>
        <h1 className="text-2xl font-bold">Patio · {checkpoint.site.name}</h1>
      </div>
      <p className="text-muted-foreground">
        Remolques que quedaron en patio (drop &amp; hook). Para sacar uno, registra la salida del tracto que lo engancha con «Engancha remolque del patio».
      </p>
      <form className="flex gap-2">
        {estado && <input type="hidden" name="estado" value={estado} />}
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="Económico, placas, contenedor, cajón o transportista" className="h-12 pl-12 text-base" autoComplete="off" />
        </div>
        <Button size="lg" className="h-12">
          Buscar
        </Button>
      </form>
      <div className="flex gap-2">
        {FILTERS.map((f) => (
          <Link key={f.key} href={`/caseta/patio${qs(f.key)}`} className={buttonVariants({ variant: estado === f.key ? "default" : "outline" })}>
            {f.label}
          </Link>
        ))}
        <span className="ml-auto self-center font-semibold">{rows.length} remolque(s)</span>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-lg border p-6 text-center text-muted-foreground">No hay remolques en patio con ese filtro.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((y) => (
            <li
              key={y.id}
              className={cn(
                "flex items-center gap-4 rounded-lg border-l-8 bg-card p-3 shadow-sm",
                y.minutes > 72 * 60 ? "border-l-destructive" : y.minutes > 24 * 60 ? "border-l-warning" : "border-l-success",
              )}
            >
              <div className="flex size-14 shrink-0 items-center justify-center rounded-md bg-muted">
                <Container className="size-7 text-muted-foreground" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-lg font-bold">{y.economic}</span>
                  {y.plate && <span className="text-sm text-muted-foreground">{y.plate}</span>}
                  <Badge variant={y.loaded ? "default" : "secondary"}>{y.loaded ? "Cargado" : "Vacío"}</Badge>
                  <span className="text-sm">{TRAILER_TYPE[y.type] ?? y.type}</span>
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {[y.carrier, y.operation, y.containerNumber && `contenedor ${y.containerNumber}`, y.seals.length ? `${y.seals.length} sello(s)` : null].filter(Boolean).join(" · ")}
                </p>
                <YardLocation yardStayId={y.id} location={y.location} />
              </div>
              <div className="shrink-0 text-right">
                <p className="font-semibold tabular-nums">{formatDuration(y.minutes * 60_000)}</p>
                <p className="text-xs text-muted-foreground">desde {formatSiteDateTime(y.arrivedAt, tz)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
