import type { PermissionKey } from "@/lib/rbac/permissions";

export type FieldType =
  | "text"
  | "textarea"
  | "email"
  | "number"
  | "date"
  | "time"
  | "boolean"
  | "color"
  | "select"
  | "multiselect"
  | "relation";

export interface Option {
  value: string;
  label: string;
}

export interface RelationSource {
  /** Nombre del delegate de Prisma (p. ej. "site") */
  model: string;
  /** Construye la etiqueta de cada opción */
  label: (row: Record<string, unknown>) => string;
  select: Record<string, unknown>;
  where?: Record<string, unknown>;
  orderBy?: Record<string, unknown> | Record<string, unknown>[];
  /** Si el modelo relacionado tiene siteId, se filtra por el alcance del usuario */
  siteScoped?: boolean;
}

export interface FieldDef {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  options?: Option[];
  relation?: RelationSource;
  placeholder?: string;
  help?: string;
  min?: number;
  max?: number;
  maxLength?: number;
  pattern?: RegExp;
  patternMessage?: string;
  /** Validación adicional para texto (p. ej. dígito verificador de contenedor) */
  validate?: (value: string) => boolean;
  uppercase?: boolean;
  /** Ancho en la rejilla del formulario */
  wide?: boolean;
  defaultValue?: string | number | boolean | string[];
}

export type ColumnFormat = "text" | "enum" | "boolean" | "date" | "color" | "expiry" | "enumList" | "masked";

export interface ColumnDef {
  /** Ruta con puntos: "site.name" */
  path: string;
  label: string;
  format?: ColumnFormat;
  labels?: Record<string, string>;
}

/** Valores ya validados por el esquema Zod generado */
export type CatalogValues = Record<string, unknown>;

export interface CatalogContext {
  userId: string;
  mode: "create" | "update";
}

export interface CatalogDef {
  key: string; // slug de URL
  title: string; // plural
  singular: string;
  /** Género gramatical del sustantivo singular (para "Nuevo/Nueva"). */
  feminine?: boolean;
  description?: string;
  group: "Organización" | "Personas" | "Vehículos" | "Accesos" | "Configuración";
  model: string;
  viewPermission: PermissionKey;
  managePermission: PermissionKey;
  /** Acciones del registro de módulos que además deben estar activas (docs/CONFIGURACION_MODULOS.md). */
  moduleActions?: { view: string; manage: string };
  /** Catálogo de valores (C5): orden, alcance por sitio y disponibilidad por caseta. */
  valueCatalog?: boolean;
  /** Exportar/importar Excel genérico (C5). */
  excel?: boolean;
  fields: FieldDef[];
  columns: ColumnDef[];
  searchFields: string[];
  orderBy: Record<string, unknown> | Record<string, unknown>[];
  include?: Record<string, unknown>;
  /** Filtro fijo (p. ej. personas tipo DRIVER) */
  baseWhere?: Record<string, unknown>;
  /** deletedAt = baja lógica con fecha; active = desactivar */
  deleteMode: "deletedAt" | "active";
  /** Alcance por sitio: cómo filtrar y cómo obtener el sitio de un registro nuevo */
  siteScope?: {
    where: (siteIds: string[]) => Record<string, unknown>;
    /** Sitio(s) al que pertenece el registro a guardar; null = global */
    siteIdOf: (values: CatalogValues) => Promise<string | null> | string | null;
    allowGlobal?: boolean;
  };
  /** Reglas entre campos; devuelve { campo: mensaje } o null */
  crossValidate?: (values: CatalogValues) => Partial<Record<string, string>> | null;
  /** Transforma valores validados al `data` de Prisma */
  toData?: (values: CatalogValues, ctx: CatalogContext) => Record<string, unknown>;
  /** Transforma un registro de BD a valores del formulario */
  fromRecord?: (record: Record<string, unknown>) => Record<string, unknown>;
}

/** Etiqueta "Nuevo X" / "Nueva X" con concordancia de género. */
export function newRecordLabel(def: Pick<CatalogDef, "singular" | "feminine">): string {
  return `${def.feminine ? "Nueva" : "Nuevo"} ${def.singular}`;
}
