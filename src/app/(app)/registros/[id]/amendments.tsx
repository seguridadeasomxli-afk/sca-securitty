import { Check, FilePenLine, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AMENDABLE_LABEL, type AmendableField, type AmendValue, type Changes } from "@/lib/access/amendment-rules";
import { formatSiteDateTime, siteYmd } from "@/lib/time";
import { requestAmendmentAction, reviewAmendmentAction } from "./actions";

interface Amendment {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  changes: unknown;
  justification: string;
  createdAt: Date;
  reviewedAt: Date | null;
  requestedById: string;
  requestedBy: { name: string };
  reviewedBy: { name: string } | null;
}

const STATUS = { PENDING: "Pendiente", APPROVED: "Autorizada", REJECTED: "Rechazada" } as const;

function localInput(d: Date | null, tz: string): string {
  if (!d) return "";
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${siteYmd(d, tz)}T${hm}`;
}

function show(f: AmendableField, v: AmendValue, tz: string): string {
  if (v === null || v === "") return "—";
  if (f === "entryAt" || f === "exitAt") return formatSiteDateTime(new Date(v as string), tz);
  if (f === "badgeReturned") return v ? "Sí" : "No";
  return String(v);
}

/** Enmiendas de un registro cerrado: historial, autorización y solicitud (D-051). */
export function Amendments(props: {
  record: { id: string; status: string; entryAt: Date; exitAt: Date | null; badgeId: string | null; badgeReturned: boolean | null; companySnapshot: string | null; notes: string | null };
  amendments: Amendment[];
  tz: string;
  userId: string;
  canAmend: boolean;
  flash: { ok?: string; error?: string };
}) {
  const { record: r, amendments, tz, userId, canAmend, flash } = props;
  const pending = amendments.some((a) => a.status === "PENDING");
  if (!canAmend && amendments.length === 0) return null;
  return (
    <Card id="enmiendas">
      <CardHeader>
        <CardTitle className="text-base">Enmiendas</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {flash.ok && <Alert variant="success">{flash.ok}</Alert>}
        {flash.error && <Alert variant="destructive">{flash.error}</Alert>}
        {amendments.length === 0 && <p className="text-sm text-muted-foreground">Sin enmiendas. Los registros cerrados no se editan: se enmiendan con justificación y autorización.</p>}
        {amendments.map((a) => (
          <div key={a.id} className="space-y-2 rounded-lg border p-3 text-sm" data-testid="amendment">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={a.status === "APPROVED" ? "success" : a.status === "REJECTED" ? "destructive" : "warning"}>{STATUS[a.status]}</Badge>
              <span className="text-muted-foreground">
                Solicitó {a.requestedBy.name} · {formatSiteDateTime(a.createdAt, tz)}
                {a.reviewedBy && ` · revisó ${a.reviewedBy.name} ${a.reviewedAt ? formatSiteDateTime(a.reviewedAt, tz) : ""}`}
              </span>
            </div>
            <ul className="space-y-0.5">
              {Object.entries(a.changes as Changes).map(([f, c]) => (
                <li key={f}>
                  <span className="text-muted-foreground">{AMENDABLE_LABEL[f as AmendableField]}:</span> {show(f as AmendableField, c!.from, tz)} → <strong>{show(f as AmendableField, c!.to, tz)}</strong>
                </li>
              ))}
            </ul>
            <p className="italic">«{a.justification}»</p>
            {a.status === "PENDING" && canAmend && a.requestedById !== userId && (
              <form action={reviewAmendmentAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="amendmentId" value={a.id} />
                <input type="hidden" name="recordId" value={r.id} />
                <Button type="submit" name="decision" value="approve" size="sm" variant="success">
                  <Check /> Autorizar
                </Button>
                <Button type="submit" name="decision" value="reject" size="sm" variant="outline">
                  <X /> Rechazar
                </Button>
              </form>
            )}
            {a.status === "PENDING" && a.requestedById === userId && <p className="text-xs text-muted-foreground">Otra persona con permiso debe autorizarla.</p>}
          </div>
        ))}
        {canAmend && r.status === "CLOSED" && !pending && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">
              <FilePenLine className="mr-1 inline size-4" /> Solicitar enmienda
            </summary>
            <form action={requestAmendmentAction} className="mt-3 grid gap-3 sm:grid-cols-2" data-testid="amend-form">
              <input type="hidden" name="id" value={r.id} />
              <div className="space-y-1">
                <Label htmlFor="entryAt">Hora de entrada (hora del sitio)</Label>
                <Input id="entryAt" name="entryAt" type="datetime-local" defaultValue={localInput(r.entryAt, tz)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="exitAt">Hora de salida (hora del sitio)</Label>
                <Input id="exitAt" name="exitAt" type="datetime-local" defaultValue={localInput(r.exitAt, tz)} />
              </div>
              {r.badgeId && (
                <div className="space-y-1">
                  <Label htmlFor="badgeReturned">Gafete devuelto</Label>
                  <NativeSelect id="badgeReturned" name="badgeReturned" defaultValue={r.badgeReturned ? "si" : "no"}>
                    <option value="si">Sí</option>
                    <option value="no">No</option>
                  </NativeSelect>
                </div>
              )}
              <div className="space-y-1">
                <Label htmlFor="companySnapshot">Empresa</Label>
                <Input id="companySnapshot" name="companySnapshot" defaultValue={r.companySnapshot ?? ""} maxLength={200} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="notes">Observaciones</Label>
                <Textarea id="notes" name="notes" defaultValue={r.notes ?? ""} rows={2} maxLength={1000} />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="justification">Justificación</Label>
                <Textarea id="justification" name="justification" required minLength={10} rows={2} placeholder="Qué se corrige y por qué (mínimo 10 caracteres)" />
              </div>
              <div>
                <Button type="submit">Solicitar enmienda</Button>
              </div>
            </form>
          </details>
        )}
      </CardContent>
    </Card>
  );
}
