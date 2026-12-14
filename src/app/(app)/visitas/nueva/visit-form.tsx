"use client";
import { useActionState } from "react";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Alert } from "@/components/ui/alert";
import { createVisitAction, type VisitFormState } from "../actions";

interface Props {
  sites: { id: string; name: string }[];
  hosts: { id: string; name: string; siteId: string }[] | null;
  companies: { id: string; legalName: string }[];
  reasons: { id: string; name: string }[];
  defaults: { siteId: string; date: string; start: string; end: string };
}

export function VisitForm({ sites, hosts, companies, reasons, defaults }: Props) {
  const [state, action, pending] = useActionState<VisitFormState, FormData>(createVisitAction, { attempt: 0 });
  const v = state.values ?? {};
  const f = state.fields ?? {};
  const err = (k: string) => f[k] && <p className="text-sm text-destructive">{f[k]}</p>;
  return (
    <form action={action} key={state.attempt} className="grid max-w-3xl gap-5 sm:grid-cols-2">
      {state.error && (
        <Alert variant="destructive" className="sm:col-span-2">
          {state.error}
        </Alert>
      )}
      <div className="space-y-2">
        <Label htmlFor="siteId">Sitio</Label>
        <NativeSelect id="siteId" name="siteId" defaultValue={v.siteId ?? defaults.siteId}>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
        {err("siteId")}
      </div>
      {hosts && (
        <div className="space-y-2">
          <Label htmlFor="hostEmployeeId">Anfitrión</Label>
          <NativeSelect id="hostEmployeeId" name="hostEmployeeId" defaultValue={v.hostEmployeeId ?? ""}>
            <option value="">Selecciona…</option>
            {hosts.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </NativeSelect>
          {err("hostEmployeeId")}
        </div>
      )}
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor="visitorName">Nombre completo del visitante</Label>
        <Input id="visitorName" name="visitorName" defaultValue={v.visitorName} required />
        {err("visitorName")}
      </div>
      <div className="space-y-2">
        <Label htmlFor="visitorEmail">Correo del visitante (recibe el QR)</Label>
        <Input id="visitorEmail" name="visitorEmail" type="email" defaultValue={v.visitorEmail} />
        {err("visitorEmail")}
      </div>
      <div className="space-y-2">
        <Label htmlFor="companyId">Empresa (catálogo)</Label>
        <NativeSelect id="companyId" name="companyId" defaultValue={v.companyId ?? ""}>
          <option value="">— No está en el catálogo —</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.legalName}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-2">
        <Label htmlFor="visitorCompanyName">Empresa (si no está en el catálogo)</Label>
        <Input id="visitorCompanyName" name="visitorCompanyName" defaultValue={v.visitorCompanyName} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="reasonId">Motivo</Label>
        <NativeSelect id="reasonId" name="reasonId" defaultValue={v.reasonId ?? ""}>
          <option value="">Selecciona…</option>
          {reasons.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid grid-cols-3 gap-3 sm:col-span-2">
        <div className="space-y-2">
          <Label htmlFor="date">Fecha</Label>
          <Input id="date" name="date" type="date" defaultValue={v.date ?? defaults.date} required />
          {err("date")}
        </div>
        <div className="space-y-2">
          <Label htmlFor="start">Desde</Label>
          <Input id="start" name="start" type="time" defaultValue={v.start ?? defaults.start} required />
          {err("start")}
        </div>
        <div className="space-y-2">
          <Label htmlFor="end">Hasta</Label>
          <Input id="end" name="end" type="time" defaultValue={v.end ?? defaults.end} required />
          {err("end")}
        </div>
        <p className="col-span-3 text-xs text-muted-foreground">Horario en la zona horaria del sitio. El QR es válido desde 2 h antes del inicio hasta la hora de fin.</p>
      </div>
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor="notes">Notas para caseta</Label>
        <Textarea id="notes" name="notes" defaultValue={v.notes} rows={2} />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" size="lg" disabled={pending}>
          <CalendarPlus /> {pending ? "Guardando…" : "Crear cita y enviar QR"}
        </Button>
      </div>
    </form>
  );
}
