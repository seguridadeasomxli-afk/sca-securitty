"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CloudOff, LogIn, LogOut, QrCode, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { QrScanner } from "@/components/caseta/qr-scanner";
import type { ScanResult } from "@/lib/access/queries";
import { useRunOrQueue } from "@/components/app/offline";
import { isNetworkError } from "@/lib/offline/queue";
import { employeeEntryAction, employeeExitAction, resolveScanAction } from "./actions";

type Pending = Extract<ScanResult, { kind: "employee" }> & { code: string };
type Flash = { variant: "success" | "destructive" | "warning"; text: string; extra?: string[] };

/**
 * Búsqueda universal / escaneo: gafete de empleado (entrada o salida en 2 toques),
 * QR de cita, folio de gafete o identificación. Funciona con lector USB (teclea + Enter).
 */
export function ScanBar({ checkpointId, canEnter, canExit, canVisit = true }: { checkpointId: string; canEnter: boolean; canExit: boolean; canVisit?: boolean }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [scanning, setScanning] = useState(false);
  const [pendingEmp, setPendingEmp] = useState<Pending | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [offlineCode, setOfflineCode] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const runOrQueue = useRunOrQueue();

  useEffect(() => inputRef.current?.focus(), []);

  const lookup = useCallback(
    (raw: string) => {
      const code = raw.trim();
      if (!code) return;
      setFlash(null);
      setPendingEmp(null);
      setOfflineCode(null);
      start(async () => {
        let r: Awaited<ReturnType<typeof resolveScanAction>>;
        try {
          if (!navigator.onLine) throw new TypeError("offline");
          r = await resolveScanAction(checkpointId, code);
        } catch (e) {
          // Sin red no se puede buscar: se ofrece entrada o salida de empleado por gafete (cola, D-048)
          if (isNetworkError(e)) return setOfflineCode(code);
          throw e;
        }
        if (!r.ok) return setFlash({ variant: "destructive", text: r.error });
        const res = r.result;
        switch (res.kind) {
          case "employee":
            if (res.terminated && !res.insideRecordId) return setFlash({ variant: "destructive", text: `${res.name} está dado de baja. No se permite el acceso.` });
            setPendingEmp({ ...res, code });
            return;
          case "visit":
            if (!canVisit) return setFlash({ variant: "warning", text: "El registro por QR de cita está desactivado en esta caseta: registra al visitante desde «Entrada persona»." });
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
    [checkpointId, router, canVisit],
  );

  /** Entrada o salida de empleado por gafete; sin red se guarda en la cola. */
  const registerEmployee = (code: string, exit: boolean, label: string) =>
    start(async () => {
      const clientId = crypto.randomUUID();
      if (exit) {
        const out = await runOrQueue(
          { kind: "employeeExit", clientId, summary: `Salida de empleado ${label}`, payload: { clientId, checkpointId, code } },
          () => employeeExitAction(checkpointId, code, clientId),
        );
        if (out.queued) setFlash({ variant: "warning", text: out.message });
        else {
          const r = out.result;
          setFlash(r.ok ? { variant: "success", text: r.message, extra: r.warnings } : { variant: "destructive", text: r.error });
        }
      } else {
        const payload = { clientId, checkpointId, code };
        const out = await runOrQueue({ kind: "employeeEntry", clientId, summary: `Entrada de empleado ${label}`, payload }, () => employeeEntryAction(payload));
        if (out.queued) setFlash({ variant: "warning", text: out.message });
        else {
          const r = out.result;
          if (!r.ok) setFlash({ variant: "destructive", text: r.error });
          else if (r.result.status === "ok") setFlash({ variant: "success", text: r.result.message, extra: r.result.warnings });
          else if (r.result.status === "denied") setFlash({ variant: "destructive", text: `Acceso negado: ${r.result.reasons.join("; ")}` });
          else setFlash({ variant: "warning", text: r.result.reasons.join("; ") });
        }
      }
      setPendingEmp(null);
      setOfflineCode(null);
      setValue("");
      inputRef.current?.focus();
      if (navigator.onLine) setTimeout(() => router.refresh(), 0);
    });

  const confirm = () => {
    if (!pendingEmp) return;
    registerEmployee(pendingEmp.code, !!pendingEmp.insideRecordId, pendingEmp.name);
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
            {entering && !canEnter && (
              <p className="text-sm font-semibold text-warning" data-testid="scan-entry-off">
                La entrada de empleados no está disponible en esta caseta.
              </p>
            )}
          </div>
          <Button size="xl" variant={entering ? "success" : "destructive"} onClick={confirm} disabled={busy || !allowed} autoFocus>
            {entering ? <LogIn /> : <LogOut />} {entering ? "Registrar entrada" : "Registrar salida"}
          </Button>
          <Button size="lg" variant="ghost" onClick={() => setPendingEmp(null)} aria-label="Cancelar">
            <X />
          </Button>
        </div>
      )}

      {offlineCode && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-destructive bg-card p-4" data-testid="offline-employee">
          <CloudOff className="size-8 text-destructive" />
          <div className="flex-1">
            <p className="text-lg font-bold">Sin conexión · gafete {offlineCode}</p>
            <p className="text-sm text-muted-foreground">
              No se puede consultar el catálogo. Si es un empleado, registra su entrada o salida y se enviará al reconectar. Visitantes: usa «Entrada persona».
            </p>
          </div>
          {canEnter && (
            <Button size="xl" variant="success" disabled={busy} onClick={() => registerEmployee(offlineCode, false, offlineCode)}>
              <LogIn /> Entrada
            </Button>
          )}
          {canExit && (
            <Button size="xl" variant="destructive" disabled={busy} onClick={() => registerEmployee(offlineCode, true, offlineCode)}>
              <LogOut /> Salida
            </Button>
          )}
          <Button size="lg" variant="ghost" onClick={() => setOfflineCode(null)} aria-label="Cancelar">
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
