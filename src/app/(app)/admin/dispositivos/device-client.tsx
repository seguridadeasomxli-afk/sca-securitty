"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Ban, Tablet } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { deviceStatusAction, enrollDeviceAction, revokeDeviceAction } from "@/lib/auth/device-actions";
import { forgetDevice, generateDeviceKeys, getStoredDevice, saveDevice } from "@/lib/offline/device";

type Current = { status: "none" } | { status: "active" | "revoked" | "unknown"; name: string; checkpoint: string };

/**
 * Registra el navegador actual como tableta de caseta. La llave privada se genera aquí y no
 * es extraíble; al servidor solo viaja la pública.
 */
export function EnrollThisTablet({ checkpoints }: { checkpoints: { id: string; label: string }[] }) {
  const router = useRouter();
  const [current, setCurrent] = useState<Current | null>(null);
  const [checkpointId, setCheckpointId] = useState(checkpoints[0]?.id ?? "");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const load = async () => {
    const d = await getStoredDevice();
    if (!d) return setCurrent({ status: "none" });
    const s = await deviceStatusAction(d.deviceId);
    setCurrent({ status: s.status, name: s.name ?? d.name, checkpoint: s.checkpoint ?? d.checkpointName });
  };

  useEffect(() => {
    void load();
  }, []);

  const supported = typeof window !== "undefined" && !!window.crypto?.subtle && typeof indexedDB !== "undefined";

  const enroll = () =>
    start(async () => {
      setMsg(null);
      try {
        const { privateKey, publicJwk } = await generateDeviceKeys();
        const r = await enrollDeviceAction({ checkpointId, name, publicKey: publicJwk });
        if (!r.ok || !r.deviceId) return setMsg({ ok: false, text: r.ok ? "No se pudo registrar." : r.error });
        const cp = checkpoints.find((c) => c.id === checkpointId)?.label ?? "";
        await saveDevice({ deviceId: r.deviceId, name: name.trim(), checkpointName: cp, privateKey });
        setMsg({ ok: true, text: `${r.message} Cierra tu sesión: los oficiales ya pueden entrar aquí con su PIN.` });
        setName("");
        await load();
        router.refresh();
      } catch {
        setMsg({ ok: false, text: "Este navegador no permitió generar la llave de la tableta." });
      }
    });

  return (
    <Card className="space-y-4 p-4" data-testid="enroll-tablet">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Tablet className="size-5" /> Este equipo
      </h2>
      {current?.status === "active" && (
        <Alert variant="success" data-testid="this-device">
          Este equipo es la tableta registrada <strong>{current.name}</strong> ({current.checkpoint}).
        </Alert>
      )}
      {current && (current.status === "revoked" || current.status === "unknown") && (
        <Alert variant="warning">
          Este navegador guarda la tableta «{current.name}», pero está revocada o fuera de tu alcance. Regístrala de nuevo si corresponde.{" "}
          <button type="button" className="underline" onClick={() => void forgetDevice().then(load)}>
            Olvidarla
          </button>
        </Alert>
      )}
      {current?.status === "none" && <p className="text-sm text-muted-foreground">Este equipo no está registrado como tableta de caseta.</p>}
      {!supported && <Alert variant="destructive">Este navegador no soporta llaves no extraíbles (WebCrypto + IndexedDB). Usa Chrome, Edge o Safari actualizados por HTTPS.</Alert>}
      {msg && <Alert variant={msg.ok ? "success" : "destructive"}>{msg.text}</Alert>}
      {current && current.status !== "active" && supported && (
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="space-y-1">
            <Label htmlFor="device-checkpoint">Caseta</Label>
            <NativeSelect id="device-checkpoint" value={checkpointId} onChange={(e) => setCheckpointId(e.target.value)}>
              {checkpoints.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="space-y-1">
            <Label htmlFor="device-name">Nombre de la tableta</Label>
            <Input id="device-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Tableta caseta norte 1" maxLength={80} />
          </div>
          <Button onClick={enroll} disabled={pending || !checkpointId || name.trim().length < 3}>
            <Tablet /> {pending ? "Registrando…" : "Registrar esta tableta"}
          </Button>
        </div>
      )}
    </Card>
  );
}

export function RevokeDeviceButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-1">
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => {
          const reason = window.prompt(`Motivo para revocar «${name}» (extravío, robo, reemplazo…):`);
          if (reason === null) return;
          start(async () => {
            const fd = new FormData();
            fd.set("id", id);
            fd.set("reason", reason);
            const r = await revokeDeviceAction(fd);
            if (!r.ok) setError(r.error);
            router.refresh();
          });
        }}
      >
        <Ban /> Revocar
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
