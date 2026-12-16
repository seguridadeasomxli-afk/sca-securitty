// Genera un par de llaves age para los respaldos (SEC-018). La pública va en
// BACKUP_AGE_RECIPIENTS; la privada se guarda FUERA del servidor (bóveda, sobre sellado).
import * as age from "age-encryption";

const identity = await age.generateX25519Identity();
const recipient = await age.identityToRecipient(identity);
process.stdout.write(`# creada: ${new Date().toISOString()}\n# llave pública (BACKUP_AGE_RECIPIENTS): ${recipient}\n${identity}\n`);
process.stderr.write(`\nLlave pública: ${recipient}\nGuarda las 3 líneas de arriba (la privada) fuera del servidor. Sin ella no se pueden restaurar los respaldos.\n`);
