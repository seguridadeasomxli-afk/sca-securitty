import { LogOut, MonitorSmartphone } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { revokeMySessionAction, revokeOtherSessionsAction } from "@/lib/auth/session-actions";
import { activeSessions } from "@/lib/auth/sessions";
import { formatSiteDateTime } from "@/lib/time";

/** Nombre legible del navegador y sistema a partir del user-agent. */
export function describeUserAgent(ua: string | null): string {
  if (!ua) return "Equipo desconocido";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} en ${os}` : browser;
}

const MFA_LABEL: Record<string, string> = { totp: "app de autenticación", webauthn: "passkey", recovery: "código de recuperación", none: "solo contraseña" };

/** Sesiones activas de la cuenta, con cierre individual y «cerrar todas las demás» (SEC-006). */
export async function SessionsPanel({ userId, currentSid, timezone, notice }: { userId: string; currentSid?: string; timezone: string; notice?: string }) {
  const sessions = await activeSessions(userId);
  const others = sessions.filter((s) => s.id !== currentSid).length;
  return (
    <Card id="sesiones">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MonitorSmartphone className="size-5" /> Sesiones activas
        </CardTitle>
        <CardDescription>Equipos donde tu cuenta está abierta. Cierra las que no reconozcas y cambia tu contraseña.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {notice === "cerrada" && <Alert variant="success">Sesión cerrada.</Alert>}
        {notice && /^\d+$/.test(notice) && <Alert variant="success">Se cerraron {notice} sesiones.</Alert>}
        <ul className="divide-y rounded border text-sm" data-testid="sessions-list">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <span>
                <strong>{describeUserAgent(s.userAgent)}</strong> {s.id === currentSid && <Badge variant="success">Esta sesión</Badge>}
                <span className="block text-xs text-muted-foreground">
                  IP {s.ip ?? "—"} · inició {formatSiteDateTime(s.createdAt, timezone)} con {MFA_LABEL[s.mfaMethod ?? "none"] ?? s.mfaMethod} · última actividad{" "}
                  {formatSiteDateTime(s.lastSeenAt, timezone)} · vence {formatSiteDateTime(s.expiresAt, timezone)}
                </span>
              </span>
              <form action={revokeMySessionAction}>
                <input type="hidden" name="id" value={s.id} />
                <Button type="submit" variant="outline" size="sm">
                  <LogOut /> Cerrar
                </Button>
              </form>
            </li>
          ))}
        </ul>
        {others > 0 && (
          <form action={revokeOtherSessionsAction}>
            <Button type="submit" variant="destructive">
              <LogOut /> Cerrar todas las demás ({others})
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
