"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { CheckCircle2, LogIn, QrCode, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { QrScanner } from "@/components/caseta/qr-scanner";
import { employeeEntryAction } from "../../actions";

/** Entrada de empleado: escanear (o teclear) y registrar. Con lector USB basta un escaneo. */
export function EmployeeEntry({ checkpointId }: { checkpointId: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [scan, setScan] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; extra?: string[] } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => inputRef.current?.focus(), []);

  const register = (value: string) => {
    if (!value.trim()) return;
    start(async () => {
      const r = await employeeEntryAction({ clientId: crypto.randomUUID(), checkpointId, code: value });
      if (!r.ok) setMsg({ ok: false, text: r.error });
      else if (r.result.status === "ok") setMsg({ ok: true, text: r.result.message, extra: r.result.warnings });
      else if (r.result.status === "denied") setMsg({ ok: false, text: `Acceso negado: ${r.result.reasons.join("; ")}` });
      else setMsg({ ok: false, text: r.result.reasons.join("; ") });
      setCode("");
      inputRef.current?.focus();
    });
  };

  return (
    <div className="space-y-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          register(code);
        }}
      >
        <Input
          ref={inputRef}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="Escanea el gafete o escribe el número de empleado"
          className="h-16 text-xl"
          autoComplete="off"
          aria-label="Gafete o número de empleado"
        />
        <Button type="button" size="lg" variant="outline" className="h-16" onClick={() => setScan(true)} aria-label="Escanear con cámara">
          <QrCode className="!size-6" />
        </Button>
      </form>
      <Button size="xl" variant="success" className="w-full" disabled={pending || !code.trim()} onClick={() => register(code)}>
        <LogIn /> {pending ? "Registrando…" : "Registrar entrada"}
      </Button>
      {msg && (
        <Alert variant={msg.ok ? "success" : "destructive"} className="flex items-start gap-3 text-lg">
          {msg.ok ? <CheckCircle2 className="!size-7 shrink-0" /> : <XCircle className="!size-7 shrink-0" />}
          <div>
            <p className="font-bold">{msg.text}</p>
            {msg.extra?.map((w) => (
              <p key={w} className="text-base">
                {w}
              </p>
            ))}
          </div>
        </Alert>
      )}
      {scan && (
        <QrScanner
          onClose={() => setScan(false)}
          onResult={(t) => {
            setScan(false);
            register(t);
          }}
        />
      )}
    </div>
  );
}
