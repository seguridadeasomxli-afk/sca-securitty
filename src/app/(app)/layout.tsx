import { AppShell } from "@/components/app/app-shell";
import { IdleGuard } from "@/components/app/idle-guard";
import { visibleNav } from "@/components/app/nav";
import { requirePagePermission } from "@/lib/auth/session";
import { logoutAction } from "./actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePagePermission();
  async function logout() {
    "use server";
    await logoutAction("salida");
  }
  async function idleLogout() {
    "use server";
    await logoutAction("inactividad");
  }
  return (
    <AppShell items={visibleNav(user.permissions)} userId={user.id} userName={user.name} roleName={user.roleName} logout={logout}>
      {children}
      <IdleGuard minutes={user.idleMinutes} onTimeout={idleLogout} />
    </AppShell>
  );
}
