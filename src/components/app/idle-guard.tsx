"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { purgeQueueKeys } from "@/lib/offline/device";

const EVENTS = ["pointerdown", "keydown", "touchstart", "wheel", "mousemove"] as const;
const WARNING_SECONDS = 60;

/**
 * Cierra la sesión tras `minutes` sin interacción (D-008). Muestra un aviso
 * durante el último minuto para que el guardia pueda continuar.
 */
export function IdleGuard({ minutes, onTimeout }: { minutes: number; onTimeout: () => Promise<void> }) {
  const lastActivity = useRef(Date.now());
  const [remaining, setRemaining] = useState<number | null>(null);
  const firing = useRef(false);

  useEffect(() => {
    const touch = () => {
      lastActivity.current = Date.now();
    };
    EVENTS.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = window.setInterval(() => {
      const left = Math.round((lastActivity.current + minutes * 60_000 - Date.now()) / 1000);
      if (left <= 0 && !firing.current) {
        firing.current = true;
        void purgeQueueKeys().finally(() => onTimeout());
      } else {
        setRemaining(left <= WARNING_SECONDS ? Math.max(left, 0) : null);
      }
    }, 1000);
    return () => {
      EVENTS.forEach((e) => window.removeEventListener(e, touch));
      window.clearInterval(timer);
    };
  }, [minutes, onTimeout]);

  if (remaining === null) return null;
  return (
    <div role="alertdialog" aria-live="assertive" className="fixed inset-x-0 bottom-0 z-50 border-t bg-warning p-4 text-warning-foreground">
      <div className="container flex flex-wrap items-center justify-between gap-3">
        <p className="font-semibold">Tu sesión se cerrará por inactividad en {remaining} s.</p>
        <Button variant="secondary" onClick={() => (lastActivity.current = Date.now())}>
          Seguir trabajando
        </Button>
      </div>
    </div>
  );
}
