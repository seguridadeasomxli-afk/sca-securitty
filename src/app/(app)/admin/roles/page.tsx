import { Save } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { PERMISSIONS, type PermissionKey } from "@/lib/rbac/permissions";
import { saveRoleMatrixAction } from "./actions";

export const metadata = { title: "Roles y permisos" };

const ROLE_ORDER = ["SUPERADMIN", "SECURITY_MANAGER", "SHIFT_SUPERVISOR", "GUARD", "HOST", "AUDITOR", "SHIPPING"];

export default async function RolesPage({ searchParams }: { searchParams: Promise<{ guardado?: string }> }) {
  await requirePagePermission("roles.manage");
  const sp = await searchParams;
  const roles = (await prisma.role.findMany({ include: { permissions: { include: { permission: true } }, _count: { select: { users: true } } } })).sort(
    (a, b) => ROLE_ORDER.indexOf(a.key) - ROLE_ORDER.indexOf(b.key),
  );
  const granted = new Map(roles.map((r) => [r.id, new Set(r.permissions.map((p) => p.permission.key))]));
  const groups = new Map<string, PermissionKey[]>();
  for (const [key, meta] of Object.entries(PERMISSIONS) as [PermissionKey, { group: string }][]) {
    groups.set(meta.group, [...(groups.get(meta.group) ?? []), key]);
  }

  return (
    <form action={saveRoleMatrixAction}>
      <PageHeader
        title="Roles y permisos"
        description="Permisos granulares por acción. Los cambios aplican de inmediato a las sesiones activas."
        actions={
          <Button type="submit">
            <Save /> Guardar cambios
          </Button>
        }
      />
      {sp.guardado && <Alert variant="success" className="mb-4">Permisos actualizados y registrados en auditoría.</Alert>}
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted">
            <tr>
              <th className="p-3 text-left">Permiso</th>
              {roles.map((r) => (
                <th key={r.id} className="min-w-[110px] p-3 text-center align-bottom">
                  <span className="block font-semibold">{r.name}</span>
                  <span className="block text-xs font-normal text-muted-foreground">{r._count.users} usuarios</span>
                </th>
              ))}
            </tr>
            <tr className="border-b">
              <td className="p-3 text-xs text-muted-foreground">Cierre por inactividad (min)</td>
              {roles.map((r) => (
                <td key={r.id} className="p-2 text-center">
                  <Input
                    type="number"
                    name={`idle:${r.id}`}
                    defaultValue={r.idleTimeoutMinutes ?? 30}
                    min={5}
                    max={720}
                    disabled={r.key === "SUPERADMIN"}
                    className="mx-auto h-8 w-20 text-center"
                    aria-label={`Minutos de inactividad para ${r.name}`}
                  />
                </td>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...groups.entries()].map(([group, keys]) => (
              <GroupRows key={group} group={group} keys={keys} roles={roles} granted={granted} />
            ))}
          </tbody>
        </table>
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">El rol Superadministrador conserva todos los permisos para evitar bloqueos administrativos.</p>
    </form>
  );
}

function GroupRows({
  group,
  keys,
  roles,
  granted,
}: {
  group: string;
  keys: PermissionKey[];
  roles: { id: string; key: string; name: string }[];
  granted: Map<string, Set<string>>;
}) {
  return (
    <>
      <tr className="bg-muted/40">
        <td colSpan={roles.length + 1} className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {group}
        </td>
      </tr>
      {keys.map((key) => (
        <tr key={key} className="border-b hover:bg-muted/30">
          <td className="p-3">
            <p className="font-medium">{PERMISSIONS[key].description}</p>
            <p className="font-mono text-xs text-muted-foreground">{key}</p>
          </td>
          {roles.map((r) => (
            <td key={r.id} className="p-3 text-center">
              <input
                type="checkbox"
                name={`perm:${r.id}`}
                value={key}
                defaultChecked={granted.get(r.id)?.has(key)}
                disabled={r.key === "SUPERADMIN"}
                className="size-5"
                aria-label={`${PERMISSIONS[key].description} — ${r.name}`}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
