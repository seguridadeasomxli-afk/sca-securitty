import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Pagination({
  page,
  pages,
  total,
  makeHref,
}: {
  page: number;
  pages: number;
  total: number;
  makeHref: (page: number) => string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 pt-4 text-sm">
      <p className="text-muted-foreground">
        {total.toLocaleString("es-MX")} registro{total === 1 ? "" : "s"} · página {page} de {pages}
      </p>
      <div className="flex gap-2">
        <Link
          aria-disabled={page <= 1}
          href={makeHref(Math.max(1, page - 1))}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), page <= 1 && "pointer-events-none opacity-50")}
        >
          <ChevronLeft /> Anterior
        </Link>
        <Link
          aria-disabled={page >= pages}
          href={makeHref(Math.min(pages, page + 1))}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), page >= pages && "pointer-events-none opacity-50")}
        >
          Siguiente <ChevronRight />
        </Link>
      </div>
    </div>
  );
}
