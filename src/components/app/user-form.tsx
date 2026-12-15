"use client";
import { PASSWORD_HINT } from "@/lib/validation/password";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import type { UserFormState } from "@/app/(app)/admin/usuarios/actions";

interface SiteOption {
  id: string;
  name: string;
  checkpoints: { id: string; name: string }[];
}

interface Props {
  action: (prev: UserFormState, fd: FormData) => Promise<UserFormState>;
  roles: { id: string; name: string; key: string }[];
  orgWideRoleIds: string[];
  sites: SiteOption[];
  employees: { id: string; label: string }[];
  initial: Record<string, string | boolean | string[]>;
  isNew: boolean;
}

export function UserForm({ action, roles, orgWideRoleIds, sites, employees, initial, isNew }: Props) {
  const [state, formAction, pending] = useActionState(action, { attempt: 0 });
  const v = state.values ?? initial;
  const [roleId, setRoleId] = useState(String(v.roleId ?? ""));
  const [selectedSites, setSelectedSites] = useState<Set<string>>(new Set((v.siteIds as string[]) ?? []));
  const orgWide = orgWideRoleIds.includes(roleId);
  const e = state.errors ?? {};
  const checkpoints = new Set((v.checkpointIds as string[]) ?? []);

  return (
    <form key={state.attempt} action={formAction} className="space-y-6" noValidate>
      {state.message && <Alert variant="destructive">{state.message}</Alert>}
      <fieldset disabled={pending} className="grid gap-5 md:grid-cols-2">
        <Field id="name" label="Nombre completo" error={e.name}>
          <Input id="name" name="name" defaultValue={String(v.name ?? "")} required aria-invalid={!!e.name} />
        </Field>
        <Field id="username" label="Usuario" error={e.username}>
          <Input id="username" name="username" defaultValue={String(v.username ?? "")} autoCapitalize="none" required aria-invalid={!!e.username} />
        </Field>
        <Field id="email" label="Correo" error={e.email}>
          <Input id="email" name="email" type="email" defaultValue={String(v.email ?? "")} required aria-invalid={!!e.email} />
        </Field>
        <Field id="roleId" label="Rol" error={e.roleId}>
          <NativeSelect id="roleId" name="roleId" value={roleId} onChange={(ev) => setRoleId(ev.target.value)} aria-invalid={!!e.roleId}>
            <option value="">Selecciona…</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="employeeId" label="Empleado vinculado (anfitrión)" error={e.employeeId} help="Necesario para anfitriones que pre-registran visitas.">
          <NativeSelect id="employeeId" name="employeeId" defaultValue={String(v.employeeId ?? "")}>
            <option value="">— Ninguno —</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field
          id="password"
          label={isNew ? "Contraseña inicial" : "Nueva contraseña (opcional)"}
          error={e.password}
          help={PASSWORD_HINT}
        >
          <Input id="password" name="password" type="password" autoComplete="new-password" aria-invalid={!!e.password} />
        </Field>
        <div className="flex items-center gap-3">
          <input id="active" name="active" type="checkbox" defaultChecked={v.active === true} className="size-5" />
          <Label htmlFor="active">Cuenta activa</Label>
        </div>
      </fieldset>

      <section className="space-y-3">
        <h2 className="font-semibold">Alcance</h2>
        {orgWide ? (
          <Alert>Este rol tiene alcance sobre toda la organización; no requiere sitios asignados.</Alert>
        ) : (
          <>
            {e.siteIds && <p className="text-sm font-medium text-destructive">{e.siteIds}</p>}
            {e.checkpointIds && <p className="text-sm font-medium text-destructive">{e.checkpointIds}</p>}
            <div className="grid gap-4 md:grid-cols-2">
              {sites.map((site) => (
                <div key={site.id} className="rounded-md border p-4">
                  <label className="flex items-center gap-2 font-medium">
                    <input
                      type="checkbox"
                      name="siteIds"
                      value={site.id}
                      defaultChecked={selectedSites.has(site.id)}
                      onChange={(ev) => {
                        const next = new Set(selectedSites);
                        if (ev.target.checked) next.add(site.id);
                        else next.delete(site.id);
                        setSelectedSites(next);
                      }}
                      className="size-5"
                    />
                    {site.name}
                  </label>
                  {selectedSites.has(site.id) && site.checkpoints.length > 0 && (
                    <div className="mt-3 space-y-2 border-t pt-3">
                      <p className="text-xs uppercase text-muted-foreground">Casetas asignadas</p>
                      {site.checkpoints.map((c) => (
                        <label key={c.id} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="checkpointIds" value={c.id} defaultChecked={checkpoints.has(c.id)} className="size-4" />
                          {c.name}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <div className="flex gap-3">
        <Button type="submit" size="lg" disabled={pending}>
          <Save /> {pending ? "Guardando…" : "Guardar"}
        </Button>
        <Link href="/admin/usuarios" className={buttonVariants({ variant: "outline", size: "lg" })}>
          Cancelar
        </Link>
      </div>
    </form>
  );
}

function Field({ id, label, error, help, children }: { id: string; label: string; error?: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <p className="text-sm font-medium text-destructive">{error}</p> : help && <p className="text-xs text-muted-foreground">{help}</p>}
    </div>
  );
}
