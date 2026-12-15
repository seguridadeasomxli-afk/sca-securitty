import { Prisma } from "@prisma/client";
import { blindIndex, decryptField, ENCRYPTED_FIELD_NAMES, ENCRYPTED_FIELDS, encryptField, isEncrypted } from "./field-crypto";

/**
 * Extensión de Prisma que aplica el cifrado de campos (SEC-013) en un solo lugar:
 *  - escrituras (también anidadas: `person: { create: { idNumber } }`): cifra y llena el índice ciego;
 *  - filtros: `idNumber: x` / `{ equals | contains | startsWith | endsWith | in }` se convierten en
 *    coincidencia exacta sobre el índice ciego (D-S06); filtrar por un campo cifrado sin índice falla;
 *  - resultados: descifra cualquier campo cifrado, también en relaciones incluidas.
 * Las consultas SQL crudas (`$queryRaw`) no pasan por aquí: no deben leer estas columnas.
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v) && !(v instanceof Date) && !Buffer.isBuffer(v) && !Prisma.Decimal.isDecimal(v);

/** relaciones: modelo → campo → modelo relacionado (del DMMF generado). */
const RELATIONS: Record<string, Record<string, string>> = {};
for (const m of Prisma.dmmf.datamodel.models) {
  RELATIONS[m.name] = {};
  for (const f of m.fields) if (f.kind === "object") RELATIONS[m.name]![f.name] = f.type;
}

/** Modelos que contienen o alcanzan (por relaciones) campos cifrados: los demás se omiten. */
const touches = new Set<string>(Object.keys(ENCRYPTED_FIELDS));
for (let changed = true; changed; ) {
  changed = false;
  for (const [model, rel] of Object.entries(RELATIONS)) {
    if (!touches.has(model) && Object.values(rel).some((m) => touches.has(m))) {
      touches.add(model);
      changed = true;
    }
  }
}

export class EncryptedFieldFilterError extends Error {
  constructor(model: string, field: string) {
    super(`No se puede filtrar por ${model}.${field}: el campo está cifrado y no tiene índice de búsqueda.`);
  }
}

function encryptValue(field: string, v: unknown): unknown {
  if (typeof v === "string") return isEncrypted(v) ? v : encryptField(field, v);
  return v; // null / undefined
}

/** Cifra los campos de `data` (crear/actualizar) del modelo, recursivamente en relaciones. */
export function transformData(model: string, data: unknown): unknown {
  if (Array.isArray(data)) return data.map((d) => transformData(model, d));
  if (!isObj(data)) return data;
  const fields = ENCRYPTED_FIELDS[model] ?? {};
  const rel = RELATIONS[model] ?? {};
  const out: Obj = { ...data };
  for (const [k, v] of Object.entries(data)) {
    if (k in fields) {
      const hashCol = fields[k];
      const raw = isObj(v) && "set" in v ? v.set : v;
      if (raw === undefined) continue;
      if (raw !== null && typeof raw !== "string") continue;
      out[k] = encryptValue(k, raw);
      if (hashCol) out[hashCol] = typeof raw === "string" ? (isEncrypted(raw) ? out[hashCol] : blindIndex(raw)) : null;
    } else if (k in rel && touches.has(rel[k]!)) {
      out[k] = transformNested(rel[k]!, v);
    }
  }
  return out;
}

/** Operaciones anidadas de una relación (create, update, upsert, connectOrCreate, where…). */
function transformNested(model: string, op: unknown): unknown {
  if (Array.isArray(op)) return op.map((o) => transformNested(model, o));
  if (!isObj(op)) return op;
  const out: Obj = { ...op };
  for (const [k, v] of Object.entries(op)) {
    switch (k) {
      case "create":
      case "update":
      case "data":
        // `update` de una relación a-muchos es { where, data }
        out[k] = Array.isArray(v) || (isObj(v) && ("data" in v || "where" in v)) ? transformNested(model, v) : transformData(model, v);
        break;
      case "createMany":
        out[k] = isObj(v) ? { ...v, data: transformData(model, v.data) } : v;
        break;
      case "upsert":
      case "connectOrCreate":
      case "updateMany":
        out[k] = transformNested(model, v);
        break;
      case "where":
      case "connect":
      case "disconnect":
      case "delete":
      case "set":
      case "deleteMany":
        out[k] = typeof v === "boolean" ? v : Array.isArray(v) ? v.map((w) => transformWhere(model, w)) : transformWhere(model, v);
        break;
    }
  }
  return out;
}

function hashFilter(v: unknown): unknown {
  if (v === null) return null;
  if (typeof v === "string") return blindIndex(v) ?? "__vacío__";
  if (isObj(v)) {
    const out: Obj = {};
    for (const [op, val] of Object.entries(v)) {
      if (op === "mode") continue;
      if (op === "equals" || op === "contains" || op === "startsWith" || op === "endsWith") out.equals = hashFilter(val);
      else if (op === "in" || op === "notIn") out[op] = Array.isArray(val) ? val.map((x) => hashFilter(x)) : val;
      else if (op === "not") out.not = hashFilter(val);
    }
    return out;
  }
  return v;
}

/** Convierte filtros sobre campos cifrados en coincidencia exacta del índice ciego. */
export function transformWhere(model: string, where: unknown): unknown {
  if (Array.isArray(where)) return where.map((w) => transformWhere(model, w));
  if (!isObj(where)) return where;
  const fields = ENCRYPTED_FIELDS[model] ?? {};
  const rel = RELATIONS[model] ?? {};
  const out: Obj = {};
  for (const [k, v] of Object.entries(where)) {
    if (k === "AND" || k === "OR" || k === "NOT") out[k] = transformWhere(model, v);
    else if (k in fields) {
      const hashCol = fields[k];
      if (!hashCol) throw new EncryptedFieldFilterError(model, k);
      const h = hashFilter(v);
      // Dos filtros sobre el mismo índice (p. ej. idNumber dentro de un OR) se combinan con AND
      out[hashCol] = out[hashCol] === undefined ? h : out[hashCol];
    } else if (k in rel && touches.has(rel[k]!) && isObj(v)) {
      const target = rel[k]!;
      const keys = Object.keys(v);
      if (keys.some((x) => ["some", "every", "none", "is", "isNot"].includes(x))) {
        const r: Obj = {};
        for (const [op, w] of Object.entries(v)) r[op] = transformWhere(target, w);
        out[k] = r;
      } else out[k] = transformWhere(target, v);
    } else out[k] = v;
  }
  return out;
}

/** Descifra los campos cifrados de un resultado (cualquier profundidad). */
export function decryptResult<T>(value: T): T {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) value[i] = decryptResult(value[i]);
    return value;
  }
  if (!isObj(value)) return value;
  const o = value as Obj;
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === "string") {
      if (ENCRYPTED_FIELD_NAMES.has(k) && isEncrypted(v)) o[k] = decryptField(k, v);
    } else if (typeof v === "object" && v !== null) decryptResult(v);
  }
  return value;
}

const WRITE_DATA = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn"]);

/** Transforma los argumentos de una operación de Prisma sobre `model`. */
export function transformArgs(model: string, operation: string, args: unknown): unknown {
  if (!touches.has(model) || !isObj(args)) return args;
  const out: Obj = { ...args };
  if (out.where !== undefined) out.where = transformWhere(model, out.where);
  if (WRITE_DATA.has(operation) && out.data !== undefined) out.data = transformData(model, out.data);
  if (operation === "upsert") {
    out.create = transformData(model, out.create);
    out.update = transformData(model, out.update);
  }
  return out;
}

export const fieldEncryptionExtension = Prisma.defineExtension({
  name: "sca-field-encryption",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (!touches.has(model)) return query(args);
        const result = await query(transformArgs(model, operation, args) as typeof args);
        return decryptResult(result);
      },
    },
  },
});
