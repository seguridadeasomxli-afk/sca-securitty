"use client";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  onResult: (text: string) => void;
  onClose: () => void;
}

/** Lector de QR y código de barras con la cámara (ZXing, cargado solo al abrirlo). */
export function QrScanner({ onResult, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let done = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Este navegador no permite usar la cámara aquí (se requiere HTTPS). Escribe el código o usa un lector USB.");
        return;
      }
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: "environment" } },
          videoRef.current!,
          (result) => {
            if (result && !done) {
              done = true;
              controls.stop();
              onResult(result.getText());
            }
          },
        );
        stop = () => controls.stop();
      } catch {
        setError("No se pudo abrir la cámara. Revisa el permiso del navegador.");
      }
    })();
    return () => stop?.();
  }, [onResult]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-4" role="dialog" aria-label="Escanear código">
      <div className="flex items-center justify-between text-white">
        <p className="text-lg font-semibold">Apunta la cámara al código QR o de barras</p>
        <Button variant="secondary" size="lg" onClick={onClose}>
          <X /> Cerrar
        </Button>
      </div>
      <div className="relative mx-auto mt-4 w-full max-w-xl flex-1">
        <video ref={videoRef} playsInline muted className="h-full max-h-[70vh] w-full rounded-lg object-cover" />
        <div className="pointer-events-none absolute inset-[15%] rounded-xl border-4 border-white/70" />
        {error && <p className="absolute inset-x-4 top-4 rounded bg-background p-3 text-sm">{error}</p>}
      </div>
    </div>
  );
}
