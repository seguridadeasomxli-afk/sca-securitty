"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, ImageUp, RotateCcw, SwitchCamera, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MAX_SIDE = 1280;
const QUALITY = 0.8;

/** Reduce y convierte a JPEG para no subir fotos de varios MB desde la tablet. */
function toJpeg(source: CanvasImageSource, w: number, h: number): string {
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", QUALITY);
}

interface Props {
  label: string;
  value: string | null;
  onChange: (dataUrl: string | null) => void;
  /** "user" = cámara frontal (rostro), "environment" = trasera (identificación) */
  facing?: "user" | "environment";
  error?: string;
  hint?: string;
}

/** Captura de foto sin salir del formulario; si no hay cámara, permite elegir archivo. */
export function CameraCapture({ label, value, onChange, facing = "environment", error, hint }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(facing);
  const [camError, setCamError] = useState<string | null>(null);

  const stop = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setCamError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError("Este navegador no permite usar la cámara aquí (se requiere HTTPS). Usa «Subir archivo».");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: mode, width: { ideal: 1280 } }, audio: false });
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch {
        setCamError("No se pudo abrir la cámara. Revisa el permiso del navegador o usa «Subir archivo».");
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [open, mode]);

  const capture = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    onChange(toJpeg(v, v.videoWidth, v.videoHeight));
    setOpen(false);
  };

  const fromFile = (file: File | undefined) => {
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      onChange(toJpeg(img, img.naturalWidth, img.naturalHeight));
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <div
        className={cn(
          "relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg border-2 border-dashed bg-muted/40",
          error && "border-destructive",
        )}
      >
        {open ? (
          <>
            <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
            {camError && <p className="absolute inset-x-3 top-3 rounded bg-background/90 p-2 text-sm">{camError}</p>}
          </>
        ) : value ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value} alt={label} className="h-full w-full object-cover" />
        ) : (
          <div className="flex flex-col items-center gap-2 p-4 text-center text-muted-foreground">
            <Camera className="size-10" />
            <span className="text-sm">{hint ?? "Sin foto"}</span>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {open ? (
          <>
            <Button type="button" size="lg" className="flex-1" onClick={capture} disabled={!!camError}>
              <Camera /> Capturar
            </Button>
            <Button type="button" size="lg" variant="outline" onClick={() => setMode((m) => (m === "user" ? "environment" : "user"))} aria-label="Cambiar cámara">
              <SwitchCamera />
            </Button>
            <Button type="button" size="lg" variant="outline" onClick={() => setOpen(false)} aria-label="Cancelar">
              <X />
            </Button>
          </>
        ) : (
          <>
            <Button type="button" size="lg" variant={value ? "outline" : "default"} className="flex-1" onClick={() => setOpen(true)}>
              {value ? <RotateCcw /> : <Camera />} {value ? "Repetir foto" : "Tomar foto"}
            </Button>
            <Button type="button" size="lg" variant="outline" onClick={() => fileRef.current?.click()} aria-label="Subir archivo">
              <ImageUp />
            </Button>
          </>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture={facing}
          className="hidden"
          onChange={(e) => {
            fromFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {error && <p className="text-sm font-medium text-destructive">{error}</p>}
    </div>
  );
}
