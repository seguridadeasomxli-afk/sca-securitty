import { PrismaPg } from "@prisma/adapter-pg";

/**
 * Prisma 7 se conecta a PostgreSQL mediante el adaptador `pg` (sin motor binario). Se usa en la
 * app, el seed, el bootstrap y las pruebas. El parámetro `?schema=` de las URL heredadas no es
 * un parámetro de libpq: se quita de la URL y se pasa al adaptador.
 */
export function pgAdapter(url: string | undefined = process.env.DATABASE_URL): PrismaPg {
  // Sin URL no se lanza al importar (pruebas unitarias que no tocan la BD): la primera consulta
  // falla contra un host que nombra la variable faltante. En producción config-check la exige.
  if (!url) return new PrismaPg({ connectionString: "postgresql://falta-DATABASE_URL.invalid/sca" });
  const u = new URL(url);
  const schema = u.searchParams.get("schema") ?? undefined;
  u.searchParams.delete("schema");
  return new PrismaPg({ connectionString: u.toString() }, schema ? { schema } : undefined);
}
