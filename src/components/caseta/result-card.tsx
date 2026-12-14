import Link from "next/link";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface Props {
  tone: "success" | "danger" | "warning";
  title: string;
  warnings?: string[];
  reasons?: string[];
  note?: string;
  links: { href: string; label: string; primary?: boolean }[];
}

/** Pantalla de confirmación grande para la caseta. */
export function ResultCard({ tone, title, warnings = [], reasons = [], note, links }: Props) {
  const Icon = tone === "success" ? CheckCircle2 : tone === "danger" ? XCircle : AlertTriangle;
  return (
    <Card className={cn("border-2", tone === "success" ? "border-success" : tone === "danger" ? "border-destructive" : "border-warning")}>
      <CardContent className="space-y-4 p-8 text-center" role="status">
        <Icon className={cn("mx-auto size-16", tone === "success" ? "text-success" : tone === "danger" ? "text-destructive" : "text-warning")} />
        <p className="text-2xl font-bold">{title}</p>
        {warnings.map((w) => (
          <Alert key={w} variant="warning">
            {w}
          </Alert>
        ))}
        {reasons.map((w) => (
          <Alert key={w} variant="destructive">
            {w}
          </Alert>
        ))}
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          {links.map((l, i) => (
            <Link key={l.href + l.label} href={l.href} className={buttonVariants({ size: "lg", variant: l.primary ?? i === 0 ? "default" : "outline" })}>
              {l.label}
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
