import type { ReactNode } from "react";
import { KeyRound } from "lucide-react";
import { BrandLogo } from "@/components/app/brand-logo";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Marco común de las pantallas de recuperación (mismo estilo que el inicio de sesión). */
export function RecoveryShell({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-noche p-4 dark:bg-background">
      <Card className="w-full max-w-md border-t-[3px] border-t-brand-verde shadow-2xl shadow-black/30">
        <CardHeader className="items-center text-center">
          <div className="mb-3 pt-2">
            <BrandLogo width={150} />
          </div>
          <KeyRound className="size-6 text-brand-verde" aria-hidden="true" />
          <CardTitle className="text-2xl">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </main>
  );
}
