import Link from "next/link";
import { newRecordLabel } from "@/lib/catalogs/types";
import { notFound } from "next/navigation";
import { Download, FileSpreadsheet, Plus, Search, SlidersHorizontal } from "lucide-react";
import { CatalogCell } from "@/components/app/catalog-cell";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePagePermission } from "@/lib/auth/session";
import { getCatalog } from "@/lib/catalogs/definitions";
import { listCatalog } from "@/lib/catalogs/service";

type Params = { catalog: string };
type Search = { q?: string; page?: string; guardado?: string; baja?: string; error?: string };

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const def = getCatalog((await params).catalog);
  return { title: def?.title ?? "Catálogo" };
}

export default async function CatalogListPage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Search> }) {
  const { catalog } = await params;
  const sp = await searchParams;
  const def = getCatalog(catalog);
  if (!def) notFound();
  const user = await requirePagePermission(def.viewPermission);
  const canManage = user.permissions.has(def.managePermission);
  const page = Number(sp.page) || 1;
  const { rows, total, pages } = await listCatalog(def, user, { q: sp.q, page });
  const href = (p: number) => `/catalogos/${catalog}?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), page: String(p) })}`;

  return (
    <>
      <PageHeader
        title={def.title}
        description={def.description}
        actions={
          <>
            {catalog === "empleados" && user.permissions.has("employees.import") && (
              <Link href="/catalogos/empleados/importar" className={buttonVariants({ variant: "outline" })}>
                <FileSpreadsheet /> Importar Excel
              </Link>
            )}
            {def.valueCatalog && user.permissions.has("config.view") && (
              <Link href={`/catalogos/${catalog}/disponibilidad`} className={buttonVariants({ variant: "outline" })}>
                <SlidersHorizontal /> Disponibilidad por caseta
              </Link>
            )}
            {def.excel && (
              <a href={`/api/catalogos/${catalog}/excel`} className={buttonVariants({ variant: "outline" })}>
                <Download /> Exportar Excel
              </a>
            )}
            {def.excel && canManage && (
              <Link href={`/catalogos/${catalog}/importar`} className={buttonVariants({ variant: "outline" })}>
                <FileSpreadsheet /> Importar Excel
              </Link>
            )}
            {canManage && (
              <Link href={`/catalogos/${catalog}/nuevo`} className={buttonVariants()}>
                <Plus /> {newRecordLabel(def)}
              </Link>
            )}
          </>
        }
      />
      {sp.guardado && <Alert variant="success" className="mb-4">Registro guardado correctamente.</Alert>}
      {sp.baja && <Alert variant="success" className="mb-4">Registro dado de baja. La acción quedó en la bitácora de auditoría.</Alert>}
      {sp.error && <Alert variant="destructive" className="mb-4">{sp.error}</Alert>}
      <Card className="p-4">
        {def.searchFields.length > 0 && (
          <form className="mb-4 flex gap-2" role="search">
            <Input name="q" defaultValue={sp.q} placeholder="Buscar…" aria-label={`Buscar en ${def.title}`} className="max-w-md" />
            <Button type="submit" variant="secondary">
              <Search /> Buscar
            </Button>
          </form>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              {def.columns.map((c) => (
                <TableHead key={c.path}>{c.label}</TableHead>
              ))}
              <TableHead className="w-24 text-right">Acciones</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={def.columns.length + 1} className="py-10 text-center text-muted-foreground">
                  {sp.q ? "Sin resultados para la búsqueda." : "Aún no hay registros."}
                </TableCell>
              </TableRow>
            )}
            {rows.map((row) => (
              <TableRow key={String(row.id)}>
                {def.columns.map((c) => (
                  <TableCell key={c.path}>
                    <CatalogCell row={row} column={c} />
                  </TableCell>
                ))}
                <TableCell className="text-right">
                  <Link href={`/catalogos/${catalog}/${String(row.id)}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                    {canManage ? "Editar" : "Ver"}
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination page={page} pages={pages} total={total} makeHref={href} />
      </Card>
    </>
  );
}
