#!/usr/bin/env node
// Demo local: si otro programa ya usa el puerto de PostgreSQL (5432) o de Redis (6379) en esta
// computadora (p. ej. un Redis o PostgreSQL instalado en Windows), elige el siguiente puerto
// libre y lo guarda en .env (SCA_PG_PORT / SCA_REDIS_PORT y las URL de conexión).
// docker-compose.yml lee esas variables. Correr con los contenedores del SCA detenidos.
import { readFileSync, writeFileSync } from "node:fs";
import net from "node:net";

const ENV = ".env";
let text = readFileSync(ENV, "utf8");
const get = (k) => text.match(new RegExp(`^${k}="?([^"\\n]*)"?$`, "m"))?.[1];
const set = (k, v) => {
  const line = `${k}="${v}"`;
  text = new RegExp(`^${k}=.*$`, "m").test(text) ? text.replace(new RegExp(`^${k}=.*$`, "m"), line) : `${text.trimEnd()}\n${line}\n`;
};

const free = (port) =>
  new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen({ port, host: "127.0.0.1", exclusive: true }, () => s.close(() => resolve(true)));
  });

const services = [
  { name: "PostgreSQL", key: "SCA_PG_PORT", def: 5432, urls: ["DATABASE_URL", "MIGRATE_DATABASE_URL"] },
  { name: "Redis", key: "SCA_REDIS_PORT", def: 6379, urls: ["REDIS_URL"] },
];

for (const s of services) {
  const current = Number(get(s.key) ?? s.def);
  let port = current;
  if (!(await free(port))) {
    port = 0;
    for (let p = s.def + 1; p <= s.def + 30; p++) {
      if (p !== current && (await free(p))) { port = p; break; }
    }
    if (!port) {
      console.error(`El puerto ${current} de ${s.name} está ocupado y no encontré uno libre cerca. Cierra el programa que lo usa.`);
      process.exit(1);
    }
    console.log(`El puerto ${current} (${s.name}) lo usa otro programa de esta computadora; uso el ${port}.`);
  }
  set(s.key, String(port));
  for (const u of s.urls) {
    const v = get(u);
    if (v) set(u, v.replace(/@localhost:\d+|\/\/localhost:\d+/, (m) => m.replace(/\d+$/, String(port))));
  }
}
writeFileSync(ENV, text);
