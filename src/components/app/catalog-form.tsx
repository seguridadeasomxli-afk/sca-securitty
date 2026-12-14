"use client";
import Link from "next/link";
import { useActionState } from "react";
import { Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ClientField, FormValues } from "@/lib/catalogs/present";
import type { Option } from "@/lib/catalogs/types";
import { cn } from "@/lib/utils";
import type { CatalogFormState } from "@/app/(app)/catalogos/actions";

interface Props {
  fields: ClientField[];
  initialValues: FormValues;
  relationOptions: Record<string, Option[]>;
  action: (prev: CatalogFormState, formData: FormData) => Promise<CatalogFormState>;
  cancelHref: string;
  readOnly?: boolean;
}

export function CatalogForm({ fields, initialValues, relationOptions, action, cancelHref, readOnly }: Props) {
  const [state, formAction, pending] = useActionState(action, { attempt: 0 });
  const values = state.values ?? initialValues;

  return (
    // key: remonta el formulario con los valores enviados para no perder lo capturado tras un error
    <form key={state.attempt} action={formAction} className="space-y-6" noValidate>
      {state.message && <Alert variant="destructive">{state.message}</Alert>}
      <fieldset disabled={readOnly || pending} className="grid gap-5 md:grid-cols-2">
        {fields.map((f) => (
          <FieldInput key={f.name} field={f} value={values[f.name]} error={state.errors?.[f.name]} options={f.options ?? relationOptions[f.name] ?? []} />
        ))}
      </fieldset>
      <div className="flex gap-3">
        {!readOnly && (
          <Button type="submit" size="lg" disabled={pending}>
            <Save /> {pending ? "Guardando…" : "Guardar"}
          </Button>
        )}
        <Link href={cancelHref} className={buttonVariants({ variant: "outline", size: "lg" })}>
          {readOnly ? "Volver" : "Cancelar"}
        </Link>
      </div>
    </form>
  );
}

function FieldInput({
  field: f,
  value,
  error,
  options,
}: {
  field: ClientField;
  value: string | boolean | string[] | undefined;
  error?: string;
  options: Option[];
}) {
  const id = `f-${f.name}`;
  const describedBy = error ? `${id}-error` : f.help ? `${id}-help` : undefined;
  const common = { id, name: f.name, "aria-invalid": !!error, "aria-describedby": describedBy };
  const str = typeof value === "string" ? value : "";

  let control: React.ReactNode;
  switch (f.type) {
    case "boolean":
      return (
        <div className={cn("flex items-center gap-3 pt-6", f.wide && "md:col-span-2")}>
          <input type="checkbox" {...common} defaultChecked={value === true} className="size-5 accent-[hsl(var(--primary))]" />
          <Label htmlFor={id}>{f.label}</Label>
        </div>
      );
    case "textarea":
      control = <Textarea {...common} defaultValue={str} maxLength={f.maxLength} placeholder={f.placeholder} />;
      break;
    case "select":
    case "relation":
      control = (
        <NativeSelect {...common} defaultValue={str}>
          <option value="">{f.required ? "Selecciona…" : "— Ninguno —"}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      );
      break;
    case "multiselect": {
      const selected = new Set(Array.isArray(value) ? value : []);
      control = (
        <div className="grid grid-cols-2 gap-2 rounded-md border p-3 sm:grid-cols-3" role="group" aria-labelledby={`${id}-label`}>
          {options.map((o) => (
            <label key={o.value} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name={f.name} value={o.value} defaultChecked={selected.has(o.value)} className="size-4" />
              {o.label}
            </label>
          ))}
        </div>
      );
      break;
    }
    default: {
      const type =
        f.type === "number" ? "number" : f.type === "date" ? "date" : f.type === "time" ? "time" : f.type === "color" ? "color" : f.type === "email" ? "email" : "text";
      control = (
        <Input
          {...common}
          type={type}
          defaultValue={str}
          maxLength={f.maxLength}
          min={f.min}
          max={f.max}
          placeholder={f.placeholder}
          className={cn(f.uppercase && "uppercase", f.type === "color" && "h-10 w-24 p-1")}
        />
      );
    }
  }
  return (
    <div className={cn("space-y-2", f.wide && "md:col-span-2")}>
      <Label htmlFor={id} id={`${id}-label`}>
        {f.label}
        {f.required && <span className="text-destructive"> *</span>}
      </Label>
      {control}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : (
        f.help && (
          <p id={`${id}-help`} className="text-xs text-muted-foreground">
            {f.help}
          </p>
        )
      )}
    </div>
  );
}
