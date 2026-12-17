"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveConfig } from "@/lib/offline/config-cache";

const SCHEDULE_REFRESH_MS = 60_000;

/**
 * Mantiene la caseta al día con la configuración de módulos (D-056):
 * - guarda las acciones activas en IndexedDB para operar sin conexión;
 * - un evento CONFIG del canal en vivo (SSE) vuelve a pintar la pantalla en < 2 s;
 * - cada minuto se repinta para respetar horarios (p. ej. carga de 06:00 a 22:00).
 */
export function ConfigLive({ siteId, checkpointId, keys }: { siteId: string; checkpointId: string; keys: string[] }) {
  const router = useRouter();
  const timer = useRef<number | null>(null);
  const [live, setLive] = useState(false);
  const signature = keys.join(",");

  useEffect(() => {
    void saveConfig(checkpointId, signature ? signature.split(",") : []).catch(() => {
      /* sin IndexedDB (navegación privada): el servidor valida igual */
    });
  }, [checkpointId, signature]);

  useEffect(() => {
    // Dos repintados (0.3 s y 1.5 s): cubren la propagación de la versión entre instancias
    const refresh = () => {
      if (timer.current) return;
      timer.current = window.setTimeout(() => {
        router.refresh();
        timer.current = window.setTimeout(() => {
          timer.current = null;
          router.refresh();
        }, 1_200);
      }, 300);
    };
    const es = new EventSource(`/api/live?sitios=${encodeURIComponent(siteId)}`);
    es.onopen = () => setLive(true);
    es.onerror = () => setLive(false);
    es.addEventListener("change", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent<string>).data) as { action?: string };
        if (data.action === "CONFIG" || data.action === "RESYNC") refresh();
      } catch {
        /* evento malformado */
      }
    });
    es.addEventListener("revoked", () => {
      es.close();
      window.location.reload();
    });
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine) router.refresh();
    }, SCHEDULE_REFRESH_MS);
    return () => {
      es.close();
      window.clearInterval(tick);
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [siteId, router]);

  return <span hidden data-testid="config-live" data-keys={signature} data-live={live ? "1" : "0"} />;
}
