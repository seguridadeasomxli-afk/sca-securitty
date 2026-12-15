"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Bell,
  BellOff,
  Car,
  Container,
  Hand,
  Lock,
  Maximize2,
  Minimize2,
  Radio,
  Siren,
  Truck,
  UserRound,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/select";
import { SEVERITY_VARIANT } from "@/lib/alerts/variants";
import { ALERT_SEVERITY, PERSON_TYPE, TRAILER_TYPE, VEHICLE_CATEGORY, ZONE_TYPE } from "@/lib/labels";
import type { MonitorSnapshot } from "@/lib/monitor/queries";
import { formatDuration, formatSiteTime } from "@/lib/time";
import { cn } from "@/lib/utils";
import { acknowledgeAlertAction } from "../alertas/actions";

interface Props {
  initial: MonitorSnapshot;
  siteKey: string;
  sites: { id: string; name: string }[];
  multi: boolean;
  canManage: boolean;
  canMuster: boolean;
}

type Tab = "personas" | "vehiculos" | "carga" | "patio";
const LEVEL_DOT = { ok: "bg-success", warn: "bg-warning", over: "bg-destructive" } as const;
const LEVEL_BORDER = { ok: "border-l-success", warn: "border-l-warning", over: "border-l-destructive" } as const;
const PERSON_ORDER = ["EMPLOYEE", "VISITOR", "CONTRACTOR", "SUPPLIER", "DRIVER"] as const;
const SOUND_KEY = "sca.monitor.sound";

/** Tono corto con Web Audio: doble y agudo para críticas. */
function beep(ctx: AudioContext, critical: boolean) {
  const tones = critical ? [880, 660, 880] : [660];
  tones.forEach((f, i) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    o.type = "square";
    g.gain.value = 0.08;
    o.connect(g).connect(ctx.destination);
    const t = ctx.currentTime + i * 0.22;
    o.start(t);
    o.stop(t + 0.18);
  });
}

export function MonitorBoard({ initial, siteKey, sites, multi, canManage, canMuster }: Props) {
  const router = useRouter();
  const [snap, setSnap] = useState(initial);
  const [conn, setConn] = useState<"live" | "connecting">("connecting");
  const [tab, setTab] = useState<Tab>("personas");
  const [now, setNow] = useState(() => Date.now());
  const [soundOn, setSoundOn] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const seenAlerts = useRef(new Set(initial.alerts.map((a) => a.id)));
  const timer = useRef<number | null>(null);
  const inflight = useRef(false);
  const again = useRef(false);

  useEffect(() => setSnap(initial), [initial]);

  const refresh = useCallback(async () => {
    if (inflight.current) {
      again.current = true;
      return;
    }
    inflight.current = true;
    try {
      const r = await fetch(`/api/monitor?sitio=${encodeURIComponent(siteKey)}`, { cache: "no-store" });
      if (r.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (r.ok) setSnap((await r.json()) as MonitorSnapshot);
    } catch {
      /* se reintenta con el siguiente aviso o el sondeo */
    } finally {
      inflight.current = false;
      if (again.current) {
        again.current = false;
        void refresh();
      }
    }
  }, [siteKey]);

  // Avisos en vivo (SSE) → se pide la vista completa (agrupando ráfagas de 200 ms)
  useEffect(() => {
    const ids = siteKey === "todos" ? "" : `?sitios=${encodeURIComponent(siteKey)}`;
    const es = new EventSource(`/api/live${ids}`);
    es.onopen = () => setConn("live");
    es.onerror = () => setConn("connecting");
    // SEC-015: el servidor cerró el flujo porque la sesión o los permisos cambiaron
    es.addEventListener("revoked", () => {
      es.close();
      window.location.reload();
    });
    es.addEventListener("change", () => {
      if (timer.current) return;
      timer.current = window.setTimeout(() => {
        timer.current = null;
        void refresh();
      }, 200);
    });
    const poll = window.setInterval(() => void refresh(), 30_000);
    const tick = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => {
      es.close();
      window.clearInterval(poll);
      window.clearInterval(tick);
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [siteKey, refresh]);

  useEffect(() => {
    setSoundOn(window.localStorage.getItem(SOUND_KEY) === "1");
    const onFs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Sonido para alertas nuevas
  useEffect(() => {
    const fresh = snap.alerts.filter((a) => a.status === "OPEN" && !seenAlerts.current.has(a.id));
    snap.alerts.forEach((a) => seenAlerts.current.add(a.id));
    if (!fresh.length) return;
    setFlash(fresh[0]!.title);
    const t = window.setTimeout(() => setFlash(null), 8000);
    if (soundOn) {
      audioRef.current ??= new AudioContext();
      void audioRef.current.resume().then(() => beep(audioRef.current!, fresh.some((a) => a.severity === "CRITICAL")));
    }
    return () => window.clearTimeout(t);
  }, [snap.alerts, soundOn]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    window.localStorage.setItem(SOUND_KEY, next ? "1" : "0");
    if (next) {
      audioRef.current ??= new AudioContext();
      void audioRef.current.resume().then(() => beep(audioRef.current!, false));
    }
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void boxRef.current?.requestFullscreen();
  };
  const ack = async (id: string) => {
    const r = await acknowledgeAlertAction(id);
    if (r.ok) void refresh();
  };

  const elapsedMin = Math.max(0, Math.floor((now - Date.parse(snap.generatedAt)) / 60_000));
  const single = snap.sites.length === 1 ? snap.sites[0]! : null;
  const tz = single?.timezone ?? snap.sites[0]?.timezone ?? "America/Mexico_City";
  const siteName = useMemo(() => new Map(snap.sites.map((s) => [s.id, s.name])), [snap.sites]);
  const d = snap.detail;

  return (
    <div ref={boxRef} className={cn("space-y-4", fullscreen && "h-screen overflow-auto bg-background p-6 text-[1.05rem]")} data-testid="monitor">
      {/* Encabezado */}
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">Monitor en vivo</h1>
        <span
          className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium", conn === "live" ? "bg-success/15 text-success" : "bg-warning/20 text-warning-foreground")}
          data-testid="monitor-conn"
        >
          <Radio className={cn("size-4", conn === "live" && "animate-pulse")} /> {conn === "live" ? "En vivo" : "Reconectando…"}
        </span>
        <span className="text-sm text-muted-foreground">Actualizado {formatSiteTime(snap.generatedAt, tz)}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {(multi || sites.length > 1) && (
            <NativeSelect aria-label="Sitio" value={siteKey} onChange={(e) => router.push(`/monitor?sitio=${e.target.value}`)} className="h-10 w-56">
              {multi && <option value="todos">Todos los sitios</option>}
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          )}
          {single && canMuster && (
            <Link href={`/monitor/evacuacion?sitio=${single.id}`} className={buttonVariants({ variant: "destructive" })}>
              <Siren /> Evacuación
            </Link>
          )}
          <Button variant="outline" onClick={toggleSound} aria-pressed={soundOn}>
            {soundOn ? <Bell /> : <BellOff />} {soundOn ? "Sonido activado" : "Sonido apagado"}
          </Button>
          <Button variant="outline" onClick={toggleFullscreen}>
            {fullscreen ? <Minimize2 /> : <Maximize2 />} {fullscreen ? "Salir" : "Pantalla completa"}
          </Button>
        </div>
      </div>

      {flash && (
        <div role="alert" className="flex items-center gap-3 rounded-lg border-2 border-destructive bg-destructive/10 p-3 font-semibold text-destructive">
          <AlertTriangle className="size-6 shrink-0" /> Nueva alerta: {flash}
        </div>
      )}

      {/* Resumen por sitio */}
      {single ? (
        <SiteCounters s={single} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {snap.sites.map((s) => (
            <Link key={s.id} href={`/monitor?sitio=${s.id}`} className="rounded-xl border-2 bg-card p-4 hover:border-primary">
              <div className="flex items-center justify-between">
                <p className="text-lg font-bold">{s.name}</p>
                {s.criticalAlerts > 0 && <Badge variant="destructive">{s.criticalAlerts} críticas</Badge>}
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-1 text-sm">
                <dt className="text-muted-foreground">Personas</dt>
                <dd className="text-right text-xl font-bold tabular-nums">{s.personsTotal}</dd>
                <dt className="text-muted-foreground">Vehículos ligeros</dt>
                <dd className="text-right font-semibold tabular-nums">{Object.values(s.vehicles).reduce((a, b) => a + b, 0)}</dd>
                <dt className="text-muted-foreground">Tractos dentro</dt>
                <dd className="text-right font-semibold tabular-nums">{s.tractors}</dd>
                <dt className="text-muted-foreground">Remolques en patio</dt>
                <dd className="text-right font-semibold tabular-nums">{s.yard}</dd>
                <dt className="text-muted-foreground">Alertas pendientes</dt>
                <dd className={cn("text-right font-semibold tabular-nums", s.openAlerts && "text-destructive")}>{s.openAlerts}</dd>
              </dl>
            </Link>
          ))}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        {/* Detalle (un solo sitio) */}
        {d && (
          <section className="space-y-3 xl:col-span-2">
            <nav className="grid grid-cols-4 gap-2" aria-label="Detalle">
              {(
                [
                  ["personas", `Personas (${d.people.length})`],
                  ["vehiculos", `Vehículos (${d.vehicles.length})`],
                  ["carga", `Carga (${d.cargo.length})`],
                  ["patio", `Patio (${d.yard.length})`],
                ] as [Tab, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setTab(k)}
                  aria-pressed={tab === k}
                  className={cn("h-11 rounded-lg border-2 text-sm font-semibold", tab === k ? "border-primary bg-primary text-primary-foreground" : "bg-card")}
                >
                  {label}
                </button>
              ))}
            </nav>
            <div className={cn("space-y-2 overflow-auto pr-1", fullscreen ? "max-h-[calc(100vh-22rem)]" : "max-h-[38rem]")}>
              {tab === "personas" &&
                (d.people.length ? (
                  d.people.map((p) => (
                    <div key={p.id} className={cn("flex items-center gap-3 rounded-lg border-l-8 bg-card p-2 shadow-sm", LEVEL_BORDER[p.level])} data-testid="monitor-person">
                      {p.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.photoUrl} alt="" className="size-12 shrink-0 rounded-md object-cover" loading="lazy" />
                      ) : (
                        <div className="flex size-12 shrink-0 items-center justify-center rounded-md bg-muted">
                          <UserRound className="size-6 text-muted-foreground" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{p.fullName}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {[PERSON_TYPE[p.personType], p.company, p.host && `Visita a ${p.host}`, p.badgeFolio && `Gafete ${p.badgeFolio}`].filter(Boolean).join(" · ")}
                        </p>
                        {p.zones.length > 0 && <p className="truncate text-xs">Zonas: {p.zones.map((z) => ZONE_TYPE[z] ?? z).join(", ")}</p>}
                      </div>
                      <Stay at={p.entryAt} minutes={p.minutes + elapsedMin} level={p.level} tz={tz} />
                    </div>
                  ))
                ) : (
                  <Empty text="No hay personas dentro." />
                ))}
              {tab === "vehiculos" &&
                (d.vehicles.length ? (
                  d.vehicles.map((v) => (
                    <div key={v.id} className={cn("flex items-center gap-3 rounded-lg border-l-8 bg-card p-2 shadow-sm", LEVEL_BORDER[v.level])}>
                      <div className="flex size-12 shrink-0 items-center justify-center rounded-md bg-muted">
                        <Car className="size-6 text-muted-foreground" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">
                          {v.plate} <span className="text-sm font-normal text-muted-foreground">{VEHICLE_CATEGORY[v.category]}</span>
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{[v.description, v.driverName, v.parkingSpot && `Cajón ${v.parkingSpot}`].filter(Boolean).join(" · ")}</p>
                      </div>
                      <Stay at={v.entryAt} minutes={v.minutes + elapsedMin} level={v.level} tz={tz} />
                    </div>
                  ))
                ) : (
                  <Empty text="No hay vehículos ligeros dentro." />
                ))}
              {tab === "carga" &&
                (d.cargo.length ? (
                  d.cargo.map((c) => (
                    <div
                      key={c.id}
                      className={cn("flex items-center gap-3 rounded-lg border-l-8 bg-card p-2 shadow-sm", c.status === "EXIT_BLOCKED" ? "border-l-destructive ring-2 ring-destructive" : LEVEL_BORDER[c.level])}
                      data-testid="monitor-cargo"
                    >
                      <div className="flex size-12 shrink-0 items-center justify-center rounded-md bg-muted">
                        {c.status === "EXIT_BLOCKED" ? <Lock className="size-6 text-destructive" /> : <Truck className="size-6 text-muted-foreground" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">
                          {c.tractorEconomic ?? c.tractorPlate}
                          {c.trailerEconomic ? ` / ${c.trailerEconomic}` : ""}
                          {c.status === "EXIT_BLOCKED" && (
                            <Badge variant="destructive" className="ml-2">
                              Salida bloqueada
                            </Badge>
                          )}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {[c.carrier, c.driverName, c.movement, c.operation, c.shipmentCode, c.dock && `Andén ${c.dock}`].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <Stay at={c.entryAt} minutes={c.minutes + elapsedMin} level={c.level} tz={tz} />
                    </div>
                  ))
                ) : (
                  <Empty text="No hay unidades de carga dentro." />
                ))}
              {tab === "patio" &&
                (d.yard.length ? (
                  d.yard.map((y) => (
                    <div key={y.id} className="flex items-center gap-3 rounded-lg border bg-card p-2 shadow-sm">
                      <div className="flex size-12 shrink-0 items-center justify-center rounded-md bg-muted">
                        <Container className="size-6 text-muted-foreground" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">
                          {y.economic} <Badge variant={y.loaded ? "default" : "secondary"}>{y.loaded ? "Cargado" : "Vacío"}</Badge>
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {[TRAILER_TYPE[y.type] ?? y.type, y.containerNumber, y.carrier, y.operation, y.location && `Cajón ${y.location}`].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <p className="shrink-0 text-right font-bold tabular-nums">{formatDuration((y.minutes + elapsedMin) * 60_000)}</p>
                    </div>
                  ))
                ) : (
                  <Empty text="No hay remolques en patio." />
                ))}
            </div>
          </section>
        )}

        {/* Columna lateral: alertas, flujo y feed */}
        <aside className={cn("space-y-4", !d && "xl:col-span-3 xl:grid xl:grid-cols-3 xl:gap-4 xl:space-y-0")}>
          <section className="rounded-xl border bg-card p-3" data-testid="monitor-alerts">
            <h2 className="mb-2 flex items-center gap-2 font-semibold">
              <AlertTriangle className="size-5 text-destructive" /> Alertas activas ({snap.alerts.length})
            </h2>
            <ul className="max-h-80 space-y-2 overflow-auto">
              {snap.alerts.length === 0 && <li className="text-sm text-muted-foreground">Sin alertas pendientes.</li>}
              {snap.alerts.map((a) => (
                <li key={a.id} className={cn("rounded-md border p-2 text-sm", a.status === "OPEN" && a.severity === "CRITICAL" && "border-destructive bg-destructive/5")}>
                  <div className="flex items-start gap-2">
                    <Badge variant={SEVERITY_VARIANT[a.severity as keyof typeof SEVERITY_VARIANT]}>{ALERT_SEVERITY[a.severity]}</Badge>
                    <Link href={`/alertas/${a.id}`} className="flex-1 font-medium hover:underline">
                      {a.title}
                    </Link>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <span>
                      {!single && `${siteName.get(a.siteId)} · `}
                      {formatSiteTime(a.createdAt, tz)} · {a.typeLabel}
                      {a.acknowledgedBy && ` · atiende ${a.acknowledgedBy}`}
                    </span>
                    {canManage && a.status === "OPEN" && (
                      <Button size="sm" variant="outline" className="ml-auto h-7" onClick={() => void ack(a.id)}>
                        <Hand className="size-3" /> Atender
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-xl border bg-card p-3">
            <h2 className="mb-2 font-semibold">Flujo de la última hora por caseta</h2>
            <ul className="space-y-2 text-sm">
              {snap.flow.map((f) => {
                const max = Math.max(1, ...snap.flow.map((x) => Math.max(x.entries, x.exits)));
                return (
                  <li key={f.checkpointId}>
                    <p className="flex justify-between">
                      <span className="truncate">
                        {!single && `${siteName.get(f.siteId)} · `}
                        {f.name}
                      </span>
                      <span className="tabular-nums text-muted-foreground">
                        {f.entries} ent. · {f.exits} sal.
                      </span>
                    </p>
                    <div className="mt-1 flex h-2 gap-1">
                      <div className="rounded bg-success" style={{ width: `${(f.entries / max) * 50}%` }} />
                      <div className="rounded bg-destructive/70" style={{ width: `${(f.exits / max) * 50}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="rounded-xl border bg-card p-3" data-testid="monitor-feed">
            <h2 className="mb-2 font-semibold">Eventos en vivo</h2>
            <ul className="max-h-96 divide-y overflow-auto text-sm">
              {snap.feed.map((f) => (
                <li key={f.id} className="flex items-start gap-2 py-1.5">
                  <FeedIcon kind={f.kind} />
                  <div className="min-w-0 flex-1">
                    {f.href ? (
                      <Link href={f.href} className="font-medium hover:underline">
                        {f.text}
                      </Link>
                    ) : (
                      <span className="font-medium">{f.text}</span>
                    )}
                    <p className="truncate text-xs text-muted-foreground">
                      {!single && `${siteName.get(f.siteId)} · `}
                      {f.detail}
                    </p>
                  </div>
                  <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{formatSiteTime(f.at, tz)}</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

function SiteCounters({ s }: { s: MonitorSnapshot["sites"][number] }) {
  const cell = (label: string, value: number, tone?: string, testid?: string) => (
    <div key={label} className={cn("rounded-lg border bg-card p-3", tone)} data-testid={testid}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-3xl font-bold tabular-nums">{value}</p>
    </div>
  );
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
        <div className="col-span-3 flex items-center gap-3 rounded-lg border-2 border-primary bg-card p-3 md:col-span-1">
          <Users className="size-8 text-primary" />
          <div>
            <p className="text-xs text-muted-foreground">Personas dentro</p>
            <p className="text-4xl font-bold tabular-nums" data-testid="monitor-persons-total">
              {s.personsTotal}
            </p>
          </div>
        </div>
        {PERSON_ORDER.map((t) => cell(PERSON_TYPE[t]!, s.persons[t] ?? 0))}
      </div>
      <div className="grid grid-cols-3 gap-2 md:grid-cols-6 xl:grid-cols-9">
        {cell("Tractos", s.tractors, undefined, "monitor-tractors")}
        {cell("Remolques", s.trailers)}
        {cell("En patio (cargados)", s.yardLoaded)}
        {cell("Utilitarios en sitio", s.utilitiesOnSite)}
        {cell("Utilitarios fuera", s.utilitiesOut)}
        {(["EMPLOYEE", "VISITOR", "SUPPLIER", "CONTRACTOR"] as const).map((c) => cell(`Vehículos ${VEHICLE_CATEGORY[c]!.toLowerCase()}`, s.vehicles[c] ?? 0))}
      </div>
      {s.blocked > 0 && (
        <p className="flex items-center gap-2 rounded-lg border-2 border-destructive bg-destructive/10 p-2 font-semibold text-destructive">
          <Lock className="size-5" /> {s.blocked} unidad(es) con salida bloqueada
        </p>
      )}
    </div>
  );
}

function Stay({ at, minutes, level, tz }: { at: string; minutes: number; level: "ok" | "warn" | "over"; tz: string }) {
  return (
    <div className="shrink-0 text-right">
      <p className="flex items-center justify-end gap-1.5 font-bold tabular-nums">
        <span className={cn("size-3 rounded-full", LEVEL_DOT[level])} />
        {formatDuration(minutes * 60_000)}
      </p>
      <p className="text-xs text-muted-foreground">desde {formatSiteTime(at, tz)}</p>
    </div>
  );
}

function FeedIcon({ kind }: { kind: string }) {
  if (kind === "entry") return <ArrowDownLeft className="mt-0.5 size-4 shrink-0 text-success" aria-label="Entrada" />;
  if (kind === "exit") return <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label="Salida" />;
  if (kind === "denied") return <Ban className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Negado" />;
  return <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-label="Alerta" />;
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-lg border p-6 text-center text-muted-foreground">{text}</p>;
}
