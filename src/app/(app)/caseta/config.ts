import "server-only";
import { redirect } from "next/navigation";
import type { CurrentUser } from "@/lib/auth/session";
import { checkpointView } from "@/lib/modules/guards";
import { enabledKeys } from "@/lib/modules/service";
import { describeBlock } from "@/lib/modules/resolve";
import { currentCheckpoint } from "./checkpoint";

type Checkpoint = NonNullable<Awaited<ReturnType<typeof currentCheckpoint>>["checkpoint"]>;

/** Acciones activas en la caseta para este usuario (configuración de módulos + permisos). */
export async function casetaConfig(user: CurrentUser, checkpoint: Checkpoint) {
  const map = await checkpointView(user, checkpoint);
  const keys = enabledKeys(map);
  const set = new Set(keys);
  return {
    keys,
    on: (key: string) => set.has(key),
    /** Alguna acción hija activa (p. ej. "pedestrian.entry"). */
    any: (prefix: string) => keys.some((k) => k.startsWith(`${prefix}.`)),
    /** Motivo por el que una acción no está disponible (sin la causa de permisos). */
    reason: (key: string) => {
      const r = map.get(key);
      if (!r || r.enabled) return "";
      const causes = r.causes.filter((c) => c.code !== "permission");
      return causes.length ? describeBlock({ ...r, causes }) : describeBlock(r);
    },
  };
}
export type CasetaConfig = Awaited<ReturnType<typeof casetaConfig>>;

/** Caseta de este dispositivo y su configuración; sin caseta elegida vuelve al inicio de caseta. */
export async function casetaContext(user: CurrentUser) {
  const { checkpoint, all } = await currentCheckpoint(user);
  if (!checkpoint) redirect("/caseta");
  return { checkpoint, all, cfg: await casetaConfig(user, checkpoint) };
}
