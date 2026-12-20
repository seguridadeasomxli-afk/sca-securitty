"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Repinta la página del servidor cuando llega un aviso en vivo (SSE) de los tipos indicados.
 * El aviso solo dice «qué cambió»; los datos los vuelve a pedir la página con los permisos del usuario.
 */
export function LiveRefresh({ siteId, entityTypes, pollMs = 30_000, onChange }: { siteId: string; entityTypes: string[]; pollMs?: number; onChange?: (entityType: string | null) => void }) {
  const router = useRouter();
  const timer = useRef<number | null>(null);
  const [conn, setConn] = useState<"connecting" | "live">("connecting");
  const types = entityTypes.join(",");
  const cb = useRef(onChange);
  useEffect(() => {
    cb.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const wanted = new Set(types.split(","));
    const es = new EventSource(`/api/live?sitios=${encodeURIComponent(siteId)}`);
    es.onopen = () => setConn("live");
    es.onerror = () => setConn("connecting");
    es.addEventListener("revoked", () => {
      es.close();
      window.location.reload();
    });
    es.addEventListener("change", (ev) => {
      let t: string | null = null;
      try {
        t = (JSON.parse((ev as MessageEvent<string>).data) as { entityType?: string | null }).entityType ?? null;
      } catch {
        /* aviso sin datos */
      }
      if (t && !wanted.has(t)) return;
      cb.current?.(t);
      if (timer.current) return;
      timer.current = window.setTimeout(() => {
        timer.current = null;
        router.refresh();
      }, 250);
    });
    const poll = window.setInterval(() => router.refresh(), pollMs);
    return () => {
      es.close();
      window.clearInterval(poll);
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [siteId, types, pollMs, router]);

  return (
    <span data-testid="live-conn" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className={conn === "live" ? "size-2 rounded-full bg-success" : "size-2 animate-pulse rounded-full bg-warning"} />
      {conn === "live" ? "En vivo" : "Conectando…"}
    </span>
  );
}
