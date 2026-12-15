#!/usr/bin/env node
// Verifica una exportación firmada de la bitácora del SCA (formato sca-bitacora/v1), sin
// acceso al sistema ni a sus secretos. Uso: node scripts/verificar-bitacora.mjs archivo.json
// Comprueba: firma Ed25519 del manifiesto, sha256 de las filas, hash de cada fila y encadenamiento.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";

function stable(v) {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (typeof v === "object") {
    const e = Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${e.map(([k, x]) => `${JSON.stringify(k)}:${stable(x)}`).join(",")}}`;
  }
  return JSON.stringify(v);
}
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

const file = process.argv[2];
if (!file) {
  console.error("Uso: node scripts/verificar-bitacora.mjs bitacora.json");
  process.exit(2);
}
const { manifiesto, firma, filas } = JSON.parse(readFileSync(file, "utf8"));
const errors = [];
const key = createPublicKey(manifiesto.llavePublica);
if (!verify(null, Buffer.from(stable(manifiesto)), key, Buffer.from(firma, "base64"))) errors.push("La firma del manifiesto NO es válida.");
if (sha256(stable(filas)) !== manifiesto.sha256Filas) errors.push("El contenido de las filas no coincide con sha256Filas.");
if (filas.length !== manifiesto.filas) errors.push("El número de filas no coincide con el manifiesto.");
let prev = manifiesto.hashAnteriorInicial;
for (const r of filas) {
  const h = sha256(stable({ at: r.at, userId: r.userId, action: r.action, entityType: r.entityType, entityId: r.entityId, before: r.before ?? null, after: r.after ?? null, ip: r.ip, userAgent: r.userAgent, deviceId: r.deviceId, prevHash: r.prevHash }));
  if (h !== r.hash) errors.push(`Fila ${r.id}: el contenido no coincide con su hash.`);
  if (r.prevHash !== prev) errors.push(`Fila ${r.id}: no enlaza con la fila anterior.`);
  prev = r.hash;
}
console.log(`Archivo: ${file}\nRango: ${manifiesto.desde} → ${manifiesto.hasta}\nFilas: ${filas.length}${manifiesto.truncado ? " (truncado)" : ""}\nHuella de la llave pública: ${sha256(manifiesto.llavePublica).slice(0, 16)}`);
if (errors.length) {
  console.error(`\nVERIFICACIÓN FALLIDA (${errors.length}):\n- ${errors.slice(0, 20).join("\n- ")}`);
  process.exit(1);
}
console.log("\nVERIFICACIÓN CORRECTA: firma, contenido y encadenamiento íntegros.");
