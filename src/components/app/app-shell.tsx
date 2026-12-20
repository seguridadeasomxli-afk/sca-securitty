"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  ToggleRight,
  TextCursorInput,
  Activity,
  AlertTriangle,
  Ban,
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck,
  CalendarClock,
  ClipboardList,
  DoorOpen,
  Home,
  LogOut,
  Menu,
  ScrollText,
  Settings,
  ShieldCheck,
  UserCog,
  UserRound,
  Users,
  X, Tablet, Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/app/brand-logo";
import { ConnectionIndicator, OfflineProvider } from "./offline";
import { purgeQueueKeys } from "@/lib/offline/device";
import { ThemeToggle } from "./theme-toggle";
import type { NavItem } from "./nav";

const ICONS = {
  home: Home,
  catalogs: BookOpen,
  users: Users,
  roles: UserCog,
  audit: ScrollText,
  settings: Settings,
  profile: UserRound,
  blacklist: Ban,
  caseta: DoorOpen,
  visits: CalendarCheck,
  records: ClipboardList,
  bell: Bell,
  monitor: Activity,
  alerts: AlertTriangle,
  analytics: BarChart3,
  reports: CalendarClock,
  privacy: ShieldCheck,
  tablet: Tablet,
  modules: ToggleRight,
  fields: TextCursorInput,
  shipping: Megaphone,
} as const;

interface Props {
  items: NavItem[];
  userId: string;
  userName: string;
  roleName: string;
  logout: () => Promise<void>;
  children: React.ReactNode;
}

export function AppShell({
  items,
  userId,
  userName,
  roleName,
  logout,
  children,
}: Props) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);
  // El elemento más específico gana (p. ej. lista restringida dentro de catálogos)
  const activeHref = items
    .filter((i) => isActive(i.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const sections = Array.from(new Set(items.map((i) => i.section)));

  const nav = (
    <nav
      className="flex flex-1 flex-col gap-6 overflow-y-auto p-4"
      aria-label="Navegación principal"
    >
      {sections.map((section) => (
        <div key={section}>
          <p className="mb-2 px-3 text-[0.68rem] font-medium uppercase tracking-[0.18em] text-white/45">
            {section}
          </p>
          <ul className="space-y-1">
            {items
              .filter((i) => i.section === section)
              .map((item) => {
                const Icon = ICONS[item.icon];
                const active = item.href === activeHref;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-aqua",
                        active
                          ? "bg-white/10 text-white before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-brand-verde"
                          : "text-white/70 hover:bg-white/5 hover:text-white",
                      )}
                    >
                      <Icon className={cn("size-5", active ? "text-brand-aqua" : "text-white/55")} />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <OfflineProvider userId={userId} userName={userName}>
      <div className="flex min-h-screen">
        {/* Barra lateral (escritorio) */}
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-brand-noche bg-brand-noche text-white lg:flex print:!hidden">
          <Brand />
          {nav}
        </aside>

        {/* Cajón (tablet / móvil) */}
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button
              className="absolute inset-0 bg-black/50"
              aria-label="Cerrar menú"
              onClick={() => setOpen(false)}
            />
            <aside className="absolute left-0 top-0 flex h-full w-72 flex-col bg-brand-noche text-white">
              <div className="flex items-center justify-between border-b border-white/10 pr-2">
                <Brand />
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-white/80 hover:bg-white/10 hover:text-white"
                  onClick={() => setOpen(false)}
                  aria-label="Cerrar menú"
                >
                  <X />
                </Button>
              </div>
              {nav}
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="print:hidden sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setOpen(true)}
              aria-label="Abrir menú"
            >
              <Menu />
            </Button>
            <div className="flex-1" />
            <ConnectionIndicator />
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold leading-tight">{userName}</p>
              <p className="text-xs text-muted-foreground">{roleName}</p>
            </div>
            <ThemeToggle />
            <form
              action={logout}
              onSubmit={() => {
                // La cola sin conexión queda cifrada e ilegible sin la llave del usuario (SEC-022)
                void purgeQueueKeys();
                // Las páginas guardadas para uso sin conexión no deben quedar para el siguiente usuario
                navigator.serviceWorker?.controller?.postMessage({
                  type: "clear-pages",
                });
              }}
            >
              <Button variant="outline" size="sm" type="submit">
                <LogOut /> <span className="hidden sm:inline">Salir</span>
              </Button>
            </form>
          </header>
          <main className="flex-1 p-4 md:p-6 print:p-0">{children}</main>
        </div>
      </div>
    </OfflineProvider>
  );
}

/** Isologo horizontal en blanco sobre Navy Noche (kit de marca: mínimo 120 px de ancho). */
function Brand() {
  return (
    <div className="flex h-20 items-center px-5">
      <BrandLogo tone="white" size="sm" />
    </div>
  );
}
