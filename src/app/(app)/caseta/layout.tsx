import { getCurrentUser } from "@/lib/auth/session";
import { ConfigLive } from "@/components/caseta/config-live";
import { currentCheckpoint } from "./checkpoint";
import { casetaConfig } from "./config";

/** Todas las pantallas de caseta se actualizan solas cuando cambia la configuración de módulos. */
export default async function CasetaLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  const { checkpoint } = user ? await currentCheckpoint(user) : { checkpoint: null };
  const cfg = user && checkpoint ? await casetaConfig(user, checkpoint) : null;
  return (
    <>
      {children}
      {checkpoint && cfg && <ConfigLive siteId={checkpoint.siteId} checkpointId={checkpoint.id} keys={cfg.keys} />}
    </>
  );
}
