import { prisma } from "@/lib/db";
import {
  BADGE_STATUS,
  BADGE_TYPE,
  CHECKPOINT_DIRECTION,
  CHECKPOINT_MODALITY,
  COMPANY_STATUS,
  COMPANY_TYPE,
  DEVICE_TYPE,
  DOCUMENT_TYPE,
  EMPLOYEE_STATUS,
  MOVEMENT_BEHAVIOR,
  PERSON_TYPE,
  RESTRICTED_TARGET,
  RESTRICTION_LEVEL,
  TRAILER_TYPE,
  VEHICLE_CATEGORY,
  ZONE_TYPE,
  options,
} from "@/lib/labels";
import { SITE_TIMEZONES } from "@/lib/time";
import {
  EMPLOYEE_NUMBER_REGEX,
  PHONE_REGEX,
  PLATE_REGEX,
  RFC_REGEX,
  isValidContainerNumber,
} from "@/lib/validation/identifiers";
import type { CatalogDef, CatalogValues, FieldDef, RelationSource } from "./types";

// ---------------------------------------------------------------------------
// Fuentes de relaciones reutilizables
// ---------------------------------------------------------------------------

const siteRel: RelationSource = {
  model: "site",
  select: { id: true, code: true, name: true },
  where: { deletedAt: null },
  orderBy: { name: "asc" },
  label: (r) => `${r.name}`,
  siteScoped: true,
};
const zoneRel: RelationSource = {
  model: "zone",
  select: { id: true, name: true, site: { select: { name: true } } },
  where: { deletedAt: null },
  orderBy: [{ site: { name: "asc" } }, { name: "asc" }],
  label: (r) => `${(r.site as { name: string }).name} · ${r.name}`,
  siteScoped: true,
};
const checkpointRel: RelationSource = {
  model: "checkpoint",
  select: { id: true, name: true, site: { select: { name: true } } },
  where: { deletedAt: null },
  orderBy: [{ site: { name: "asc" } }, { name: "asc" }],
  label: (r) => `${(r.site as { name: string }).name} · ${r.name}`,
  siteScoped: true,
};
const companyRel = (types?: string[]): RelationSource => ({
  model: "company",
  select: { id: true, legalName: true, tradeName: true },
  where: { deletedAt: null, ...(types ? { type: { in: types } } : {}) },
  orderBy: { legalName: "asc" },
  label: (r) => `${r.tradeName ?? r.legalName}`,
});
const idTypeRel: RelationSource = {
  model: "identificationType",
  select: { id: true, name: true },
  where: { active: true },
  orderBy: { name: "asc" },
  label: (r) => `${r.name}`,
};
const accessLevelRel: RelationSource = {
  model: "accessLevel",
  select: { id: true, name: true },
  where: { active: true },
  orderBy: { name: "asc" },
  label: (r) => `${r.name}`,
};
const employeeRel: RelationSource = {
  model: "employee",
  select: { id: true, fullName: true, employeeNumber: true },
  where: { deletedAt: null, status: "ACTIVE" },
  orderBy: { fullName: "asc" },
  label: (r) => `${r.fullName} (${r.employeeNumber})`,
  siteScoped: true,
};
const personRel: RelationSource = {
  model: "person",
  select: { id: true, fullName: true, type: true },
  where: { deletedAt: null, anonymizedAt: null },
  orderBy: { fullName: "asc" },
  label: (r) => `${r.fullName} · ${PERSON_TYPE[String(r.type)] ?? ""}`,
};

// ---------------------------------------------------------------------------
// Campos comunes
// ---------------------------------------------------------------------------

const f = {
  site: (required = true): FieldDef => ({ name: "siteId", label: "Sitio", type: "relation", relation: siteRel, required }),
  name: (label = "Nombre"): FieldDef => ({ name: "name", label, type: "text", required: true, maxLength: 120 }),
  code: (label = "Clave"): FieldDef => ({
    name: "code",
    label,
    type: "text",
    required: true,
    maxLength: 20,
    uppercase: true,
    pattern: /^[A-Z0-9_-]+$/,
    patternMessage: "Solo letras, números, guion y guion bajo",
  }),
  active: (): FieldDef => ({ name: "active", label: "Activo", type: "boolean", defaultValue: true }),
  /** Orden en listas (C5) */
  sortOrder: (): FieldDef => ({ name: "sortOrder", label: "Orden", type: "number", min: 0, max: 100000, defaultValue: 0, help: "Menor aparece primero; empate → nombre." }),
  /** Alcance del valor (C5): vacío = todos los sitios */
  valueSite: (): FieldDef => ({ name: "siteId", label: "Solo en el sitio (vacío = todos)", type: "relation", relation: siteRel }),
  plate: (required = true): FieldDef => ({
    name: "plate",
    label: "Placas",
    type: "text",
    required,
    uppercase: true,
    maxLength: 10,
    pattern: PLATE_REGEX,
    patternMessage: "Placas inválidas (letras, números y guiones)",
  }),
  plateState: (): FieldDef => ({ name: "plateState", label: "Estado de placas", type: "text", maxLength: 40 }),
  phone: (): FieldDef => ({
    name: "phone",
    label: "Teléfono",
    type: "text",
    maxLength: 20,
    pattern: PHONE_REGEX,
    patternMessage: "Teléfono de 10 dígitos",
  }),
  email: (): FieldDef => ({ name: "email", label: "Correo", type: "email" }),
};

/** Para modelos con siteId directo */
const directSiteScope = {
  where: (siteIds: string[]) => ({ siteId: { in: siteIds } }),
  siteIdOf: (v: CatalogValues) => (v.siteId as string | undefined) ?? null,
};

/** Convierte "" opcionales en null al actualizar (para poder borrar valores). */
function nullify(values: CatalogValues, fields: FieldDef[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) out[field.name] = values[field.name] === undefined ? null : values[field.name];
  return out;
}

// ---------------------------------------------------------------------------
// Definiciones
// ---------------------------------------------------------------------------

const siteFields: FieldDef[] = [
  f.code("Clave del sitio"),
  f.name("Nombre del sitio"),
  {
    name: "timezone",
    label: "Zona horaria",
    type: "select",
    required: true,
    options: SITE_TIMEZONES.map((t) => ({ value: t.value, label: t.label })),
  },
  { name: "address", label: "Dirección", type: "text", maxLength: 250, wide: true },
  { name: "hoursStart", label: "Horario de ingreso desde", type: "time", help: "Hora local. Ingresos fuera de horario generan alerta." },
  { name: "hoursEnd", label: "Horario de ingreso hasta", type: "time" },
  f.active(),
];

const personFields = (types: string[]): FieldDef[] => [
  { name: "fullName", label: "Nombre completo", type: "text", required: true, maxLength: 150, wide: true },
  ...(types.length > 1
    ? [{ name: "type", label: "Tipo", type: "select", required: true, options: options(PERSON_TYPE).filter((o) => types.includes(o.value)) } as FieldDef]
    : []),
  { name: "companyId", label: "Empresa", type: "relation", relation: companyRel() },
  { name: "idTypeId", label: "Identificación", type: "relation", relation: idTypeRel },
  { name: "idNumber", label: "Número de identificación", type: "text", maxLength: 40, uppercase: true },
  f.phone(),
  f.email(),
  { name: "accessValidFrom", label: "Acceso vigente desde", type: "date" },
  { name: "accessValidUntil", label: "Acceso vigente hasta", type: "date" },
  { name: "notes", label: "Observaciones", type: "textarea", maxLength: 1000, wide: true },
];

const driverFields: FieldDef[] = [
  ...personFields(["DRIVER"]).filter((x) => !["accessValidFrom", "accessValidUntil"].includes(x.name)),
  { name: "licenseNumber", label: "Licencia federal (número)", type: "text", required: true, maxLength: 30, uppercase: true },
  {
    name: "licenseType",
    label: "Tipo de licencia",
    type: "select",
    required: true,
    options: ["A", "B", "C", "D", "E", "F"].map((v) => ({ value: v, label: `Tipo ${v}` })),
  },
  { name: "licenseExpiresAt", label: "Vigencia de licencia", type: "date", required: true },
];

export const CATALOGS: CatalogDef[] = [
  // ---------------------------- Organización ----------------------------
  {
    key: "sitios",
    title: "Sitios",
    singular: "sitio",
    description: "Bases / instalaciones con zona horaria propia.",
    group: "Organización",
    model: "site",
    viewPermission: "catalogs.view",
    managePermission: "sites.manage",
    fields: siteFields,
    columns: [
      { path: "code", label: "Clave" },
      { path: "name", label: "Nombre" },
      { path: "timezone", label: "Zona horaria" },
      { path: "active", label: "Activo", format: "boolean" },
    ],
    searchFields: ["code", "name"],
    orderBy: { name: "asc" },
    deleteMode: "deletedAt",
    siteScope: {
      where: (siteIds) => ({ id: { in: siteIds } }),
      siteIdOf: () => null,
      allowGlobal: false,
    },
    toData: (v, ctx) => {
      const { hoursStart, hoursEnd, ...rest } = v;
      const data: Record<string, unknown> = {
        ...nullify(rest, siteFields.filter((x) => !["hoursStart", "hoursEnd"].includes(x.name))),
        operatingHours: hoursStart && hoursEnd ? { start: hoursStart, end: hoursEnd } : undefined,
      };
      if (ctx.mode === "create") {
        data.organization = { connect: { id: "org_default" } };
      }
      return data;
    },
    fromRecord: (r) => {
      const hours = r.operatingHours as { start?: string; end?: string } | null;
      return { ...r, hoursStart: hours?.start ?? "", hoursEnd: hours?.end ?? "" };
    },
  },
  {
    key: "zonas",
    title: "Zonas internas",
    singular: "zona",
    feminine: true,
    group: "Organización",
    model: "zone",
    viewPermission: "catalogs.view",
    managePermission: "sites.manage",
    fields: [
      f.site(),
      f.name("Nombre de la zona"),
      { name: "type", label: "Tipo de zona", type: "select", required: true, options: options(ZONE_TYPE) },
      f.active(),
    ],
    columns: [
      { path: "site.name", label: "Sitio" },
      { path: "name", label: "Zona" },
      { path: "type", label: "Tipo", format: "enum", labels: ZONE_TYPE },
      { path: "active", label: "Activa", format: "boolean" },
    ],
    include: { site: { select: { name: true } } },
    searchFields: ["name"],
    orderBy: [{ site: { name: "asc" } }, { name: "asc" }],
    deleteMode: "deletedAt",
    siteScope: directSiteScope,
  },
  {
    key: "andenes",
    title: "Andenes",
    singular: "andén",
    group: "Organización",
    model: "dock",
    viewPermission: "catalogs.view",
    managePermission: "sites.manage",
    fields: [
      f.site(),
      { name: "zoneId", label: "Zona", type: "relation", relation: zoneRel },
      f.code("Clave del andén"),
      f.name("Nombre del andén"),
      f.active(),
    ],
    columns: [
      { path: "site.name", label: "Sitio" },
      { path: "code", label: "Clave" },
      { path: "name", label: "Andén" },
      { path: "zone.name", label: "Zona" },
      { path: "active", label: "Activo", format: "boolean" },
    ],
    include: { site: { select: { name: true } }, zone: { select: { name: true } } },
    searchFields: ["code", "name"],
    orderBy: [{ site: { name: "asc" } }, { code: "asc" }],
    deleteMode: "deletedAt",
    siteScope: directSiteScope,
  },
  {
    key: "casetas",
    title: "Casetas",
    singular: "caseta",
    feminine: true,
    description: "Puntos de control de entrada, salida o mixtos.",
    group: "Organización",
    model: "checkpoint",
    viewPermission: "catalogs.view",
    managePermission: "sites.manage",
    fields: [
      f.site(),
      f.code("Clave de la caseta"),
      f.name("Nombre de la caseta"),
      { name: "direction", label: "Tipo", type: "select", required: true, options: options(CHECKPOINT_DIRECTION) },
      { name: "modality", label: "Modalidad", type: "select", required: true, options: options(CHECKPOINT_MODALITY) },
      f.active(),
    ],
    columns: [
      { path: "site.name", label: "Sitio" },
      { path: "code", label: "Clave" },
      { path: "name", label: "Caseta" },
      { path: "direction", label: "Tipo", format: "enum", labels: CHECKPOINT_DIRECTION },
      { path: "modality", label: "Modalidad", format: "enum", labels: CHECKPOINT_MODALITY },
      { path: "active", label: "Activa", format: "boolean" },
    ],
    include: { site: { select: { name: true } } },
    searchFields: ["code", "name"],
    orderBy: [{ site: { name: "asc" } }, { code: "asc" }],
    deleteMode: "deletedAt",
    siteScope: directSiteScope,
  },
  {
    key: "dispositivos",
    title: "Dispositivos",
    singular: "dispositivo",
    description: "Tablets, cámaras y lectores QR asignados a casetas.",
    group: "Organización",
    model: "device",
    viewPermission: "catalogs.view",
    managePermission: "sites.manage",
    fields: [
      { name: "checkpointId", label: "Caseta", type: "relation", relation: checkpointRel, required: true },
      { name: "type", label: "Tipo", type: "select", required: true, options: options(DEVICE_TYPE) },
      f.name("Nombre del dispositivo"),
      { name: "identifier", label: "Identificador / núm. de serie", type: "text", required: true, maxLength: 80 },
      f.active(),
    ],
    columns: [
      { path: "checkpoint.site.name", label: "Sitio" },
      { path: "checkpoint.name", label: "Caseta" },
      { path: "type", label: "Tipo", format: "enum", labels: DEVICE_TYPE },
      { path: "name", label: "Nombre" },
      { path: "identifier", label: "Identificador" },
    ],
    include: { checkpoint: { select: { name: true, site: { select: { name: true } } } } },
    searchFields: ["name", "identifier"],
    orderBy: { name: "asc" },
    deleteMode: "deletedAt",
    siteScope: {
      where: (siteIds) => ({ checkpoint: { siteId: { in: siteIds } } }),
      siteIdOf: async (v) =>
        (await prisma.checkpoint.findUnique({ where: { id: String(v.checkpointId) }, select: { siteId: true } }))?.siteId ??
        "__none__",
    },
  },
  {
    key: "turnos",
    title: "Turnos",
    singular: "turno",
    group: "Organización",
    model: "shift",
    viewPermission: "catalogs.view",
    managePermission: "sites.manage",
    fields: [
      f.site(),
      f.name("Nombre del turno"),
      { name: "startTime", label: "Inicio (hora local)", type: "time", required: true },
      { name: "endTime", label: "Fin (hora local)", type: "time", required: true },
      f.active(),
    ],
    columns: [
      { path: "site.name", label: "Sitio" },
      { path: "name", label: "Turno" },
      { path: "startTime", label: "Inicio" },
      { path: "endTime", label: "Fin" },
      { path: "active", label: "Activo", format: "boolean" },
    ],
    include: { site: { select: { name: true } } },
    searchFields: ["name"],
    orderBy: [{ site: { name: "asc" } }, { startTime: "asc" }],
    deleteMode: "active",
    siteScope: directSiteScope,
  },

  // ---------------------------- Personas ----------------------------
  {
    key: "empresas",
    title: "Empresas",
    singular: "empresa",
    feminine: true,
    description: "Clientes, proveedores, contratistas, transportistas y visitantes corporativos.",
    group: "Personas",
    model: "company",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: [
      { name: "legalName", label: "Razón social", type: "text", required: true, maxLength: 200, wide: true },
      { name: "tradeName", label: "Nombre comercial", type: "text", maxLength: 120 },
      {
        name: "rfc",
        label: "RFC",
        type: "text",
        required: true,
        uppercase: true,
        maxLength: 13,
        pattern: RFC_REGEX,
        patternMessage: "RFC inválido (12 o 13 caracteres)",
      },
      { name: "type", label: "Tipo", type: "select", required: true, options: options(COMPANY_TYPE) },
      { name: "status", label: "Estatus", type: "select", required: true, options: options(COMPANY_STATUS), defaultValue: "ACTIVE" },
      f.phone(),
      f.email(),
    ],
    columns: [
      { path: "legalName", label: "Razón social" },
      { path: "rfc", label: "RFC" },
      { path: "type", label: "Tipo", format: "enum", labels: COMPANY_TYPE },
      { path: "status", label: "Estatus", format: "enum", labels: COMPANY_STATUS },
    ],
    searchFields: ["legalName", "tradeName", "rfc"],
    orderBy: { legalName: "asc" },
    deleteMode: "deletedAt",
  },
  {
    key: "documentos",
    title: "Documentos con vigencia",
    singular: "documento",
    description: "Contratos, pólizas, REPSE, IMSS, SUA y DC-3 de empresas y personas.",
    group: "Personas",
    model: "document",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: [
      { name: "type", label: "Tipo de documento", type: "select", required: true, options: options(DOCUMENT_TYPE) },
      { name: "companyId", label: "Empresa", type: "relation", relation: companyRel(), help: "Empresa o persona (al menos una)." },
      { name: "personId", label: "Persona", type: "relation", relation: personRel },
      { name: "number", label: "Folio / número", type: "text", maxLength: 60 },
      { name: "issuedAt", label: "Fecha de emisión", type: "date" },
      { name: "expiresAt", label: "Fecha de vencimiento", type: "date" },
      { name: "notes", label: "Notas", type: "textarea", maxLength: 500, wide: true },
    ],
    columns: [
      { path: "type", label: "Documento", format: "enum", labels: DOCUMENT_TYPE },
      { path: "company.legalName", label: "Empresa" },
      { path: "person.fullName", label: "Persona" },
      { path: "number", label: "Folio" },
      { path: "expiresAt", label: "Vigencia", format: "expiry" },
    ],
    include: { company: { select: { legalName: true } }, person: { select: { fullName: true } } },
    searchFields: ["number", "company.legalName", "person.fullName"],
    orderBy: { expiresAt: "asc" },
    deleteMode: "deletedAt",
    crossValidate: (v) => {
      if (!v.companyId && !v.personId) return { companyId: "Indica la empresa o la persona titular" };
      if (v.issuedAt && v.expiresAt && (v.expiresAt as Date) < (v.issuedAt as Date))
        return { expiresAt: "El vencimiento no puede ser anterior a la emisión" };
      return null;
    },
  },
  {
    key: "empleados",
    title: "Empleados",
    singular: "empleado",
    description: "Personal propio con gafete permanente. Importación masiva desde Excel.",
    group: "Personas",
    model: "employee",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: [
      {
        name: "employeeNumber",
        label: "Número de empleado",
        type: "text",
        required: true,
        uppercase: true,
        maxLength: 20,
        pattern: EMPLOYEE_NUMBER_REGEX,
      },
      { name: "fullName", label: "Nombre completo", type: "text", required: true, maxLength: 150 },
      { name: "position", label: "Puesto", type: "text", maxLength: 100 },
      { name: "department", label: "Departamento", type: "text", maxLength: 100 },
      f.site(),
      { name: "badgeCode", label: "Código QR del gafete", type: "text", required: true, maxLength: 64, help: "Valor codificado en el QR del gafete permanente." },
      { name: "accessLevelId", label: "Nivel de acceso", type: "relation", relation: accessLevelRel },
      f.email(),
      f.phone(),
      { name: "status", label: "Estatus", type: "select", required: true, options: options(EMPLOYEE_STATUS), defaultValue: "ACTIVE" },
    ],
    columns: [
      { path: "employeeNumber", label: "Núm." },
      { path: "fullName", label: "Nombre" },
      { path: "position", label: "Puesto" },
      { path: "site.name", label: "Sitio" },
      { path: "accessLevel.name", label: "Nivel" },
      { path: "status", label: "Estatus", format: "enum", labels: EMPLOYEE_STATUS },
    ],
    include: { site: { select: { name: true } }, accessLevel: { select: { name: true } } },
    searchFields: ["employeeNumber", "fullName", "badgeCode", "department"],
    orderBy: { fullName: "asc" },
    deleteMode: "deletedAt",
    siteScope: directSiteScope,
  },
  {
    key: "personas",
    title: "Visitantes, contratistas y proveedores",
    singular: "persona",
    feminine: true,
    description: "Personas externas recurrentes con vigencia de acceso.",
    group: "Personas",
    model: "person",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: personFields(["VISITOR", "CONTRACTOR", "SUPPLIER"]),
    columns: [
      { path: "fullName", label: "Nombre" },
      { path: "type", label: "Tipo", format: "enum", labels: PERSON_TYPE },
      { path: "company.legalName", label: "Empresa" },
      { path: "idNumber", label: "Identificación", format: "masked" },
      { path: "accessValidUntil", label: "Vigencia", format: "expiry" },
    ],
    include: { company: { select: { legalName: true } } },
    baseWhere: { type: { in: ["VISITOR", "CONTRACTOR", "SUPPLIER"] }, anonymizedAt: null },
    searchFields: ["fullName", "idNumber", "company.legalName"],
    orderBy: { fullName: "asc" },
    deleteMode: "deletedAt",
    crossValidate: (v) =>
      v.accessValidFrom && v.accessValidUntil && (v.accessValidUntil as Date) < (v.accessValidFrom as Date)
        ? { accessValidUntil: "La vigencia final no puede ser anterior a la inicial" }
        : v.idNumber && !v.idTypeId
          ? { idTypeId: "Indica el tipo de identificación" }
          : null,
  },
  {
    key: "choferes",
    title: "Choferes",
    singular: "chofer",
    description: "Operadores de transporte con licencia federal.",
    group: "Personas",
    model: "person",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: driverFields,
    columns: [
      { path: "fullName", label: "Nombre" },
      { path: "company.legalName", label: "Transportista" },
      { path: "driver.licenseNumber", label: "Licencia federal", format: "masked" },
      { path: "driver.licenseType", label: "Tipo" },
      { path: "driver.licenseExpiresAt", label: "Vigencia", format: "expiry" },
    ],
    include: { company: { select: { legalName: true } }, driver: true },
    baseWhere: { type: "DRIVER", anonymizedAt: null },
    searchFields: ["fullName", "driver.licenseNumber", "company.legalName"],
    orderBy: { fullName: "asc" },
    deleteMode: "deletedAt",
    toData: (v, ctx) => {
      const { licenseNumber, licenseType, licenseExpiresAt, ...person } = v;
      const driver = { licenseNumber, licenseType, licenseExpiresAt };
      return {
        ...nullify(person, driverFields.filter((x) => !x.name.startsWith("license"))),
        type: "DRIVER",
        driver: ctx.mode === "create" ? { create: driver } : { upsert: { create: driver, update: driver } },
      };
    },
    fromRecord: (r) => {
      const d = r.driver as Record<string, unknown> | null;
      return { ...r, licenseNumber: d?.licenseNumber, licenseType: d?.licenseType, licenseExpiresAt: d?.licenseExpiresAt };
    },
  },

  // ---------------------------- Vehículos ----------------------------
  {
    key: "vehiculos",
    title: "Vehículos",
    singular: "vehículo",
    description: "Tractos, utilitarios, camionetas y vehículos de empleados, visitantes y proveedores.",
    group: "Vehículos",
    model: "vehicle",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: [
      { name: "category", label: "Categoría", type: "select", required: true, options: options(VEHICLE_CATEGORY) },
      f.plate(),
      f.plateState(),
      { name: "economicNumber", label: "Número económico", type: "text", maxLength: 20, uppercase: true },
      { name: "make", label: "Marca", type: "text", maxLength: 40 },
      { name: "model", label: "Modelo", type: "text", maxLength: 40 },
      { name: "year", label: "Año", type: "number", min: 1970, max: 2100 },
      { name: "color", label: "Color", type: "text", maxLength: 30 },
      { name: "vehicleType", label: "Tipo de vehículo", type: "text", maxLength: 40, placeholder: "Sedán, pickup, van, tracto…" },
      { name: "companyId", label: "Empresa", type: "relation", relation: companyRel() },
      { name: "ownerPersonId", label: "Propietario (externo)", type: "relation", relation: personRel },
      { name: "ownerEmployeeId", label: "Propietario (empleado)", type: "relation", relation: employeeRel },
      { name: "assignedArea", label: "Área asignada (utilitarios)", type: "text", maxLength: 80 },
      { name: "responsibleEmployeeId", label: "Responsable (utilitarios)", type: "relation", relation: employeeRel },
      f.active(),
    ],
    columns: [
      { path: "plate", label: "Placas" },
      { path: "economicNumber", label: "Económico" },
      { path: "category", label: "Categoría", format: "enum", labels: VEHICLE_CATEGORY },
      { path: "make", label: "Marca" },
      { path: "model", label: "Modelo" },
      { path: "company.legalName", label: "Empresa" },
    ],
    include: { company: { select: { legalName: true } } },
    searchFields: ["plate", "economicNumber", "make", "model"],
    orderBy: { plate: "asc" },
    deleteMode: "deletedAt",
  },
  {
    key: "remolques",
    title: "Remolques y contenedores",
    singular: "remolque",
    group: "Vehículos",
    model: "trailer",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: [
      { name: "economicNumber", label: "Número económico", type: "text", required: true, maxLength: 20, uppercase: true },
      { name: "type", label: "Tipo", type: "select", required: true, options: options(TRAILER_TYPE) },
      f.plate(false),
      f.plateState(),
      {
        name: "containerNumber",
        label: "Número de contenedor",
        type: "text",
        maxLength: 11,
        uppercase: true,
        validate: isValidContainerNumber,
        patternMessage: "Número ISO 6346 inválido (ej. MSCU1234565)",
      },
      { name: "companyId", label: "Empresa", type: "relation", relation: companyRel(["CARRIER", "CLIENT"]) },
      f.active(),
    ],
    columns: [
      { path: "economicNumber", label: "Económico" },
      { path: "type", label: "Tipo", format: "enum", labels: TRAILER_TYPE },
      { path: "plate", label: "Placas" },
      { path: "containerNumber", label: "Contenedor" },
      { path: "company.legalName", label: "Empresa" },
      { path: "yardStatus", label: "En patio", format: "enum", labels: { IN_YARD: "Sí", DEPARTED: "No" } },
    ],
    include: { company: { select: { legalName: true } } },
    searchFields: ["economicNumber", "plate", "containerNumber"],
    orderBy: { economicNumber: "asc" },
    deleteMode: "deletedAt",
  },

  // ---------------------------- Accesos ----------------------------
  {
    key: "niveles-acceso",
    title: "Niveles de acceso",
    singular: "nivel de acceso",
    group: "Accesos",
    model: "accessLevel",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: [
      f.name(),
      { name: "badgeColor", label: "Color de gafete", type: "color", required: true, defaultValue: "#2563eb" },
      { name: "allowedZoneTypes", label: "Zonas permitidas", type: "multiselect", required: true, options: options(ZONE_TYPE), wide: true },
      { name: "requiresEscort", label: "Requiere escolta", type: "boolean" },
      { name: "description", label: "Descripción", type: "textarea", maxLength: 300, wide: true },
      f.active(),
    ],
    columns: [
      { path: "name", label: "Nivel" },
      { path: "badgeColor", label: "Color", format: "color" },
      { path: "allowedZoneTypes", label: "Zonas", format: "enumList", labels: ZONE_TYPE },
      { path: "requiresEscort", label: "Escolta", format: "boolean" },
    ],
    searchFields: ["name"],
    orderBy: { name: "asc" },
    deleteMode: "active",
  },
  {
    key: "gafetes",
    title: "Inventario de gafetes",
    singular: "gafete",
    group: "Accesos",
    model: "badge",
    viewPermission: "catalogs.view",
    managePermission: "badges.manage",
    fields: [
      f.site(),
      { name: "folio", label: "Folio", type: "text", required: true, maxLength: 20, uppercase: true },
      { name: "type", label: "Tipo", type: "select", required: true, options: options(BADGE_TYPE) },
      { name: "accessLevelId", label: "Nivel de acceso", type: "relation", relation: accessLevelRel, required: true },
      {
        name: "status",
        label: "Estatus",
        type: "select",
        required: true,
        options: options(BADGE_STATUS),
        defaultValue: "AVAILABLE",
        help: "“Asignado” lo controla la caseta al registrar entradas.",
      },
    ],
    columns: [
      { path: "site.name", label: "Sitio" },
      { path: "folio", label: "Folio" },
      { path: "type", label: "Tipo", format: "enum", labels: BADGE_TYPE },
      { path: "accessLevel.name", label: "Nivel" },
      { path: "status", label: "Estatus", format: "enum", labels: BADGE_STATUS },
    ],
    include: { site: { select: { name: true } }, accessLevel: { select: { name: true } } },
    searchFields: ["folio"],
    orderBy: [{ site: { name: "asc" } }, { folio: "asc" }],
    deleteMode: "deletedAt",
    siteScope: directSiteScope,
  },
  {
    key: "lista-restringida",
    title: "Lista restringida",
    singular: "registro de lista restringida",
    description: "Personas, vehículos o empresas con acceso bloqueado o condicionado.",
    group: "Accesos",
    model: "restrictedEntry",
    viewPermission: "blacklist.view",
    managePermission: "blacklist.manage",
    moduleActions: { view: "blacklist.view", manage: "blacklist.manage" },
    fields: [
      { name: "targetType", label: "Aplica a", type: "select", required: true, options: options(RESTRICTED_TARGET) },
      { name: "level", label: "Nivel", type: "select", required: true, options: options(RESTRICTION_LEVEL) },
      { name: "siteId", label: "Sitio (vacío = todos)", type: "relation", relation: siteRel },
      { name: "fullName", label: "Nombre de la persona", type: "text", maxLength: 150 },
      { name: "idNumber", label: "Número de identificación", type: "text", maxLength: 40, uppercase: true },
      { name: "plate", label: "Placas", type: "text", maxLength: 10, uppercase: true, pattern: PLATE_REGEX },
      { name: "rfc", label: "RFC de la empresa", type: "text", maxLength: 13, uppercase: true, pattern: RFC_REGEX },
      { name: "personId", label: "Persona del catálogo", type: "relation", relation: personRel },
      { name: "companyId", label: "Empresa del catálogo", type: "relation", relation: companyRel() },
      { name: "reason", label: "Motivo", type: "textarea", required: true, maxLength: 1000, wide: true },
      { name: "validFrom", label: "Vigente desde", type: "date", required: true },
      { name: "validUntil", label: "Vigente hasta (vacío = indefinido)", type: "date" },
    ],
    columns: [
      { path: "targetType", label: "Tipo", format: "enum", labels: RESTRICTED_TARGET },
      { path: "fullName", label: "Nombre" },
      { path: "idNumber", label: "Identificación", format: "masked" },
      { path: "plate", label: "Placas" },
      { path: "level", label: "Nivel", format: "enum", labels: RESTRICTION_LEVEL },
      { path: "site.name", label: "Sitio" },
      { path: "validUntil", label: "Vigencia", format: "expiry" },
      { path: "createdBy.name", label: "Alta por" },
    ],
    include: { site: { select: { name: true } }, createdBy: { select: { name: true } } },
    searchFields: ["fullName", "idNumber", "plate", "rfc", "reason"],
    orderBy: { createdAt: "desc" },
    deleteMode: "deletedAt",
    siteScope: {
      where: (siteIds) => ({ OR: [{ siteId: null }, { siteId: { in: siteIds } }] }),
      siteIdOf: (v) => (v.siteId as string | undefined) ?? null,
      allowGlobal: true,
    },
    crossValidate: (v) => {
      if (v.targetType === "PERSON" && !v.fullName && !v.idNumber && !v.personId)
        return { fullName: "Indica nombre, identificación o persona del catálogo" };
      if (v.targetType === "VEHICLE" && !v.plate) return { plate: "Indica las placas" };
      if (v.targetType === "COMPANY" && !v.rfc && !v.companyId) return { rfc: "Indica el RFC o la empresa del catálogo" };
      if (v.validUntil && (v.validUntil as Date) < (v.validFrom as Date)) return { validUntil: "Debe ser posterior al inicio" };
      return null;
    },
    toData: (v, ctx) => ({
      ...v,
      siteId: v.siteId ?? null,
      validUntil: v.validUntil ?? null,
      ...(ctx.mode === "create" ? { createdById: ctx.userId } : {}),
    }),
  },
  {
    key: "tipos-identificacion",
    title: "Tipos de identificación",
    singular: "tipo de identificación",
    group: "Configuración",
    model: "identificationType",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: [f.code(), f.name(), f.sortOrder(), f.valueSite(), f.active()],
    columns: [
      { path: "code", label: "Clave" },
      { path: "name", label: "Nombre" },
      { path: "sortOrder", label: "Orden" },
      { path: "site.name", label: "Sitio" },
      { path: "active", label: "Activo", format: "boolean" },
    ],
    include: { site: { select: { name: true } } },
    searchFields: ["code", "name"],
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    deleteMode: "active",
    siteScope: {
      where: (siteIds) => ({ OR: [{ siteId: null }, { siteId: { in: siteIds } }] }),
      siteIdOf: (v) => (v.siteId as string | undefined) ?? null,
      allowGlobal: false,
    },
    valueCatalog: true,
    excel: true,
  },
  {
    key: "motivos-visita",
    title: "Motivos de visita",
    singular: "motivo de visita",
    group: "Configuración",
    model: "visitReason",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: [f.name("Motivo"), f.sortOrder(), f.valueSite(), f.active()],
    columns: [
      { path: "name", label: "Motivo" },
      { path: "sortOrder", label: "Orden" },
      { path: "site.name", label: "Sitio" },
      { path: "active", label: "Activo", format: "boolean" },
    ],
    include: { site: { select: { name: true } } },
    searchFields: ["name"],
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    deleteMode: "active",
    siteScope: {
      where: (siteIds) => ({ OR: [{ siteId: null }, { siteId: { in: siteIds } }] }),
      siteIdOf: (v) => (v.siteId as string | undefined) ?? null,
      allowGlobal: false,
    },
    valueCatalog: true,
    excel: true,
  },
  {
    key: "tipos-movimiento",
    title: "Tipos de movimiento",
    singular: "tipo de movimiento",
    group: "Configuración",
    model: "movementType",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: [f.code(), f.name(), { name: "behavior", label: "Se comporta como", type: "select", required: true, options: options(MOVEMENT_BEHAVIOR), help: "Reglas que aplica la caseta (sellos, remolque, andén)." }, f.sortOrder(), f.valueSite(), f.active()],
    columns: [
      { path: "code", label: "Clave" },
      { path: "name", label: "Nombre" },
      { path: "sortOrder", label: "Orden" },
      { path: "site.name", label: "Sitio" },
      { path: "active", label: "Activo", format: "boolean" },
    ],
    include: { site: { select: { name: true } } },
    searchFields: ["code", "name"],
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    deleteMode: "active",
    siteScope: {
      where: (siteIds) => ({ OR: [{ siteId: null }, { siteId: { in: siteIds } }] }),
      siteIdOf: (v) => (v.siteId as string | undefined) ?? null,
      allowGlobal: false,
    },
    valueCatalog: true,
    excel: true,
  },
  {
    key: "tipos-operacion",
    title: "Tipos de operación",
    singular: "tipo de operación",
    group: "Configuración",
    model: "operationType",
    viewPermission: "catalogs.view",
    managePermission: "catalogs.manage",
    fields: [f.code(), f.name(), f.sortOrder(), f.valueSite(), f.active()],
    columns: [
      { path: "code", label: "Clave" },
      { path: "name", label: "Nombre" },
      { path: "sortOrder", label: "Orden" },
      { path: "site.name", label: "Sitio" },
      { path: "active", label: "Activo", format: "boolean" },
    ],
    include: { site: { select: { name: true } } },
    searchFields: ["code", "name"],
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    deleteMode: "active",
    siteScope: {
      where: (siteIds) => ({ OR: [{ siteId: null }, { siteId: { in: siteIds } }] }),
      siteIdOf: (v) => (v.siteId as string | undefined) ?? null,
      allowGlobal: false,
    },
    valueCatalog: true,
    excel: true,
  },
  {
    key: "sobreestancia",
    title: "Límites de sobreestancia",
    singular: "límite de sobreestancia",
    description: "Tiempo de permanencia por tipo de persona o vehículo (semáforo y alertas).",
    group: "Configuración",
    model: "overstayRule",
    viewPermission: "catalogs.view",
    managePermission: "settings.manage",
    fields: [
      { name: "siteId", label: "Sitio (vacío = todos)", type: "relation", relation: siteRel },
      { name: "personType", label: "Tipo de persona", type: "select", options: options(PERSON_TYPE) },
      { name: "vehicleCategory", label: "Categoría de vehículo", type: "select", options: options(VEHICLE_CATEGORY) },
      { name: "warnMinutes", label: "Aviso (ámbar) a los minutos", type: "number", required: true, min: 1, max: 10080 },
      { name: "limitMinutes", label: "Límite (rojo) a los minutos", type: "number", required: true, min: 1, max: 10080 },
      f.active(),
    ],
    columns: [
      { path: "site.name", label: "Sitio" },
      { path: "personType", label: "Persona", format: "enum", labels: PERSON_TYPE },
      { path: "vehicleCategory", label: "Vehículo", format: "enum", labels: VEHICLE_CATEGORY },
      { path: "warnMinutes", label: "Aviso (min)" },
      { path: "limitMinutes", label: "Límite (min)" },
      { path: "active", label: "Activo", format: "boolean" },
    ],
    include: { site: { select: { name: true } } },
    searchFields: [],
    orderBy: [{ personType: "asc" }, { vehicleCategory: "asc" }],
    deleteMode: "active",
    crossValidate: (v) => {
      if (!v.personType && !v.vehicleCategory) return { personType: "Indica tipo de persona o categoría de vehículo" };
      if (v.personType && v.vehicleCategory) return { vehicleCategory: "Elige solo uno: persona o vehículo" };
      if ((v.warnMinutes as number) >= (v.limitMinutes as number)) return { warnMinutes: "El aviso debe ser menor al límite" };
      return null;
    },
    siteScope: {
      where: (siteIds) => ({ OR: [{ siteId: null }, { siteId: { in: siteIds } }] }),
      siteIdOf: (v) => (v.siteId as string | undefined) ?? null,
      allowGlobal: true,
    },
  },
];

export function getCatalog(key: string): CatalogDef | undefined {
  return CATALOGS.find((c) => c.key === key);
}

export const CATALOG_GROUPS = ["Organización", "Personas", "Vehículos", "Accesos", "Configuración"] as const;
