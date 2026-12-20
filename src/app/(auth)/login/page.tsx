import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth/session";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { BrandLogo } from "@/components/app/brand-logo";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Iniciar sesión" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string; motivo?: string }>;
}) {
  // Solo una sesión vigente del servidor redirige (un JWT revocado no causa un ciclo)
  if (await getSessionUser()) redirect("/");
  const { callbackUrl, motivo } = await searchParams;
  // Solo se conserva la ruta interna (evita redirecciones abiertas)
  let target = "/";
  try {
    const u = new URL(callbackUrl ?? "/", "http://interno");
    target = `${u.pathname}${u.search}`;
  } catch {
    target = "/";
  }
  const notice =
    motivo === "inactividad"
      ? "Tu sesión se cerró por inactividad. Inicia sesión de nuevo."
      : motivo === "salida"
        ? "Sesión cerrada correctamente."
        : motivo === "reautenticacion"
          ? "Se cerró la sesión por varios intentos fallidos al confirmar tu identidad."
          : undefined;
  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-noche p-4 dark:bg-background">
      <div className="absolute right-4 top-4 text-white [&_button:hover]:bg-white/10 [&_button:hover]:text-white">
        <ThemeToggle />
      </div>
      <Card className="w-full max-w-md border-t-[3px] border-t-brand-verde shadow-2xl shadow-black/30">
        <CardHeader className="items-center text-center">
          <div className="mb-3 pt-2">
            <BrandLogo variant="vertical" width={104} />
          </div>
          <CardTitle className="text-xl font-semibold">Control de Accesos</CardTitle>
          <CardDescription>Sistema de vigilancia y control de accesos</CardDescription>
        </CardHeader>
        <CardContent>
          <LoginForm callbackUrl={target} notice={notice} />
          <p className="mt-4 text-center text-sm">
            <Link href="/recuperar" className="text-muted-foreground underline">
              ¿Olvidaste tu contraseña?
            </Link>
          </p>
          <p className="mt-6 text-center text-xs text-muted-foreground">
            Uso exclusivo de personal autorizado. Toda actividad queda registrada en la bitácora de auditoría.
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
