"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LogIn, LogOut, QrCode, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { QrScanner } from "@/components/caseta/qr-scanner";
import type { ScanResult } from "@/lib/access/queries";
import { employeeEntryAction, employeeExitAction, resolveScanAction } from "./actions";

type Pending = Extract<ScanResult, { kind: "employee" }> & { code: string };
type Flash = { variant: "success" | "destructive" | "warning"; text: string; extra?: string[] };

/**
 * Búsqueda universal / escaneo: gafete de empleado (entrada o salida en 2 toques),
 * QR de cita, folio de gafete o identificación. Funciona con lector USB (teclea + Enter).
 */
export function ScanBar({ checkpointId, canEnter, canExit }: { checkpointId: string; canEnter: boolean; canExit: boolean }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [scanning, setScanning] = useState(false);
  const [pendingEmp, setPendingEmp] = useState<Pending | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [busy, start] = useTransition();

  useEffect(() => inputRef.current?.focus(), []);

  const lookup = useCallback(
    (raw: string) => {
      const code = raw.trim();
      if (!code) return;
      setFlash(null);
      setPendingEmp(null);
      start(async () => {
        const r = await resolveScanAction(checkpointId, code);
        if (!r.ok) return setFlash({ variant: "destructive", text: r.error });
        const res = r.result;
        switch (res.kind) {
          case "employee":
            if (res.terminated && !res.insideRecordId) return setFlash({ variant: "destructive", text: `${res.name} está dado de baja. No se permite el acceso.` });
            setPendingEmp({ ...res, code });
            return;
          case "visit":
            return router.push(`/caseta/entrada/externo?cita=${res.visit.visitId}`);
          case "record":
            return router.push(`/caseta/salida/${res.recordId}`);
          case "goto":
            return router.push(res.href);
          case "person":
            return router.push(res.insideRecordId ? `/caseta/salida/${res.insideRecordId}` : `/caseta/entrada/externo?persona=${res.personId}`);
          default:
            return setFlash({ variant: "warning", text: res.message });
        }
      });
    },
    [checkpointId, router],
  );

  const confirm = () => {
    if (!pendingEmp) return;
    const emp = pendingEmp;
    start(async () => {
      if (emp.insideRecordId) {
        const r = await employeeExitAction(checkpointId, emp.code);
        setFlash(r.ok ? { variant: "success", text: r.message, extra: r.warnings } : { variant: "destructive", text: r.error });
      } else {
        const r = await employeeEntryAction({ clientId: crypto.randomUUID(), checkpointId, code: emp.code });
        if (!r.ok) setFlash({ variant: "destructive", text: r.error });
        else if (r.result.status === "ok") setFlash({ variant: "success", text: r.result.message, extra: r.result.warnings });
        else if (r.result.status === "denied") setFlash({ variant: "destructive", text: `Acceso negado: ${r.result.reasons.join("; ")}` });
        else setFlash({ variant: "warning", text: r.result.reasons.join("; ") });
      }
      setPendingEmp(null);
      setValue("");
      inputRef.current?.focus();
    });
    // Fuera de la transición para no dejar la barra «ocupada» mientras se refrescan los contadores.
    setTimeout(() => router.refresh(), 0);
  };

  const entering = pendingEmp && !pendingEmp.insideRecordId;
  const allowed = pendingEmp ? (entering ? canEnter : canExit) : false;

  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          lookup(value);
        }}
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={inputRef}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Escanea gafete o QR, o escribe nº de empleado, folio, identificación, placas, económico o embarque"
            className="h-14 pl-12 text-lg"
            autoComplete="off"
            aria-label="Búsqueda universal"
          />
        </div>
        {/* Nunca deshabilitar: un botón de envío deshabilitado bloquea el Enter de los lectores USB. */}
        <Button type="submit" size="lg" className="h-14">
          Buscar
        </Button>
        <Button type="button" size="lg" variant="outline" className="h-14" onClick={() => setScanning(true)} aria-label="Escanear con cámara">
          <QrCode className="!size-6" />
        </Button>
      </form>

      {pendingEmp && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-primary bg-card p-4">
          <div className="flex-1">
            <p className="text-xl font-bold">{pendingEmp.name}</p>
            <p className="text-sm text-muted-foreground">
              Empleado {pendingEmp.employeeNumber} · {pendingEmp.insideRecordId ? "Dentro del sitio" : "Fuera del sitio"}
            </p>
          </div>
          <Button size="xl" variant={entering ? "success" : "destructive"} onClick={confirm} disabled={busy || !allowed} autoFocus>
            {entering ? <LogIn /> : <LogOut />} {entering ? "Registrar entrada" : "Registrar salida"}
          </Button>
          <Button size="lg" variant="ghost" onClick={() => setPendingEmp(null)} aria-label="Cancelar">
            <X />
          </Button>
        </div>
      )}

      {flash && (
        <Alert variant={flash.variant} className="text-base">
          <p className="font-semibold">{flash.text}</p>
          {flash.extra?.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </Alert>
      )}

      {scanning && (
        <QrScanner
          onClose={() => setScanning(false)}
          onResult={(text) => {
            setScanning(false);
            setValue(text);
            lookup(text);
          }}
        />
      )}
    </div>
  );
}
