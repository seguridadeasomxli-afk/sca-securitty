// Descifra un respaldo .age hacia stdout (restauración manual, SEC-018).
//   node descifrar.mjs <respaldo.age> <archivo-identidad> > respaldo.dump
// Equivale a: age -d -i <archivo-identidad> <respaldo.age>
import { promises as fs } from "node:fs";
import { pipeline } from "node:stream/promises";
import { openDecrypted } from "./lib.mjs";

const [file, idFile] = process.argv.slice(2);
if (!file || !idFile) {
  process.stderr.write("Uso: node descifrar.mjs <respaldo.age> <archivo-identidad>\n");
  process.exit(2);
}
const identity = (await fs.readFile(idFile, "utf8")).split("\n").find((l) => l.startsWith("AGE-SECRET-KEY-"));
if (!identity) {
  process.stderr.write("El archivo de identidad no contiene una llave AGE-SECRET-KEY-\n");
  process.exit(2);
}
await pipeline(await openDecrypted(file, identity), process.stdout);
