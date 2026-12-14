import "server-only";
import { cookies } from "next/headers";
import type { CurrentUser } from "@/lib/auth/session";
import { availableCheckpoints } from "@/lib/access/service";

export const CHECKPOINT_COOKIE = "sca_cp";

/** Caseta en la que opera este dispositivo: la de la cookie si sigue permitida, o la única disponible. */
export async function currentCheckpoint(user: CurrentUser) {
  const all = await availableCheckpoints(user);
  const chosen = (await cookies()).get(CHECKPOINT_COOKIE)?.value;
  const cp = all.find((c) => c.id === chosen) ?? (all.length === 1 ? all[0] : undefined);
  return { checkpoint: cp ?? null, all };
}
