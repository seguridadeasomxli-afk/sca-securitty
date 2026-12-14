import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePagePermission } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { DEFAULT_TIMEZONE, formatSiteDateTime } from "@/lib/time";
import type { Prisma } from "@prisma/client";

export const metadata = { title: "Usuarios" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; guardado?: string; baja?: string }> }) {
  const actor = await requirePagePermission("users.manage");
  const sp = await searchParams;
  const page = Math.max(Number(sp.page) || 1, 1);
  const pageSize = 25;
  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    ...(sp.q
      ? { OR: [{ name: { contains: sp.q, mode: "insensitive" } }, { username: { contains: sp.q, mode: "insensitive" } }, { email: { contains: sp.q, mode: "insensitive" } }] }
      : {}),
    // Un administrador de sitio solo ve usuarios con al menos un sitio en su alcance
    ...(actor.siteIds ? { sites: { some: { siteId: { in: actor.siteIds } } } } : {}),
  };
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { name: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { role: true, sites: { include: { site: { select: { name: true } } } }, _count: { select: { checkpoints: true } } },
    }),
    prisma.user.count({ where }),
  ]);
  const now = new Date();
  return (
    <>
      <PageHeader
        title="Usuarios"
        description="Cuentas, roles y alcance por sitio y caseta."
        actions={
          <Link href="/admin/usuarios/nuevo" className={buttonVariants()}>
            <Plus /> Nuevo usuario
          </Link>
        }
      />
      {sp.guardado && <Alert variant="success" className="mb-4">Usuario guardado.</Alert>}
      {sp.baja && <Alert variant="success" className="mb-4">Usuario dado de baja.</Alert>}
      <Card className="p-4">
        <form className="mb-4 flex gap-2" role="search">
          <Input name="q" defaultValue={sp.q} placeholder="Nombre, usuario o correo" className="max-w-md" aria-label="Buscar usuarios" />
          <Button type="submit" variant="secondary">
            <Search /> Buscar
          </Button>
        </form>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Usuario</TableHead>
              <TableHead>Rol</TableHead>
              <TableHead>Sitios</TableHead>
              <TableHead>Casetas</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Último acceso</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.name}</TableCell>
                <TableCell className="font-mono text-xs">{u.username}</TableCell>
                <TableCell>{u.role.name}</TableCell>
                <TableCell className="max-w-[220px] text-xs">{u.sites.length ? u.sites.map((s) => s.site.name).join(", ") : "Todos"}</TableCell>
                <TableCell>{u._count.checkpoints || "—"}</TableCell>
                <TableCell className="space-x-1">
                  {u.active ? <Badge variant="success">Activo</Badge> : <Badge variant="secondary">Inactivo</Badge>}
                  {u.lockedUntil && u.lockedUntil > now && <Badge variant="destructive">Bloqueado</Badge>}
                  {u.totpEnabled && <Badge variant="outline">2FA</Badge>}
                </TableCell>
                <TableCell className="text-xs">{u.lastLoginAt ? formatSiteDateTime(u.lastLoginAt, DEFAULT_TIMEZONE) : "Nunca"}</TableCell>
                <TableCell className="text-right">
                  <Link href={`/admin/usuarios/${u.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                    Editar
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination
          page={page}
          pages={Math.max(1, Math.ceil(total / pageSize))}
          total={total}
          makeHref={(p) => `/admin/usuarios?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), page: String(p) })}`}
        />
      </Card>
    </>
  );
}
