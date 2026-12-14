"use client";
import { useEffect, useRef, useState } from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Props {
  onChange: (dataUrl: string | null) => void;
  error?: string;
}

/** Firma con el dedo o stylus. Se exporta como PNG con fondo blanco. */
export function SignaturePad({ onChange, error }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);

  const reset = () => {
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    c.width = Math.max(1, Math.round(rect.width * ratio));
    c.height = Math.max(1, Math.round(rect.height * ratio));
    const ctx = c.getContext("2d")!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#0f172a";
    setEmpty(true);
    onChange(null);
  };

  useEffect(() => {
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  return (
    <div className="space-y-2">
      <div className={cn("relative overflow-hidden rounded-lg border-2", error ? "border-destructive" : "border-input")}>
        <canvas
          ref={canvasRef}
          className="h-40 w-full touch-none bg-white"
          aria-label="Área de firma"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            last.current = point(e);
          }}
          onPointerMove={(e) => {
            if (!drawing.current || !last.current) return;
            const ctx = e.currentTarget.getContext("2d")!;
            const p = point(e);
            ctx.beginPath();
            ctx.moveTo(last.current.x, last.current.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            last.current = p;
            if (empty) setEmpty(false);
          }}
          onPointerUp={(e) => {
            drawing.current = false;
            last.current = null;
            if (!empty) onChange(e.currentTarget.toDataURL("image/png"));
          }}
          onPointerLeave={(e) => {
            if (drawing.current && !empty) onChange(e.currentTarget.toDataURL("image/png"));
            drawing.current = false;
          }}
        />
        {empty && <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">Firme aquí</span>}
      </div>
      <div className="flex items-center justify-between">
        {error ? <p className="text-sm font-medium text-destructive">{error}</p> : <span />}
        <Button type="button" variant="outline" size="sm" onClick={reset}>
          <Eraser /> Borrar firma
        </Button>
      </div>
    </div>
  );
}
