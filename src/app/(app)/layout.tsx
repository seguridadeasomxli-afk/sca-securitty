import { AppShell } from "@/components/app/app-shell";
import { IdleGuard } from "@/components/app/idle-guard";
import { NAV_MODULES, visibleNav } from "@/components/app/nav";
import { prisma } from "@/lib/db";
import { sitesWithActions } from "@/lib/modules/guards";
import { requirePagePermission } from "@/lib/auth/session";
import { logoutAction } from "./actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePagePermission();
  // Configuración de módulos: se ocultan las secciones desactivadas en todos los sitios del usuario
  const siteIds = user.siteIds ?? (await prisma.site.findMany({ where: { deletedAt: null, active: true }, select: { id: true } })).map((s) => s.id);
  const bySite = await sitesWithActions(user, siteIds, NAV_MODULES);
  const modulesOn = new Set(NAV_MODULES.filter((k) => (bySite.get(k)?.length ?? 0) > 0));
  async function logout() {
    "use server";
    await logoutAction("salida");
  }
  async function idleLogout() {
    "use server";
    await logoutAction("inactividad");
  }
  return (
    <AppShell items={visibleNav(user.permissions, modulesOn)} userId={user.id} userName={user.name} roleName={user.roleName} logout={logout}>
      {children}
      <IdleGuard minutes={user.idleMinutes} onTimeout={idleLogout} />
    </AppShell>
  );
}
