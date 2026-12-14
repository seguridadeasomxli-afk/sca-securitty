import Link from "next/link";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/registros", label: "Personas" },
  { href: "/registros/vehiculos", label: "Vehículos" },
  { href: "/registros/carga", label: "Carga" },
  { href: "/registros/utilitarios", label: "Utilitarios" },
] as const;

/** Pestañas de Registros; conserva sitio y fechas al cambiar de pestaña. */
export function RecordsTabs({ current, sp }: { current: (typeof TABS)[number]["href"]; sp: Record<string, string | undefined> }) {
  const keep = new URLSearchParams(Object.entries(sp).filter(([k, v]) => v && ["sitio", "desde", "hasta"].includes(k)) as [string, string][]).toString();
  return (
    <nav className="mb-4 flex flex-wrap gap-1 border-b" aria-label="Tipo de registro">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={keep ? `${t.href}?${keep}` : t.href}
          aria-current={current === t.href ? "page" : undefined}
          className={cn("-mb-px border-b-2 px-4 py-2 text-sm font-medium", current === t.href ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
