import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getSessionUser } from "@/lib/auth/session";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ThemeToggle } from "@/components/app/theme-toggle";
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
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <Card className="w-full max-w-md">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <ShieldCheck className="size-8" />
          </div>
          <CardTitle className="text-2xl">Control de Accesos</CardTitle>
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
