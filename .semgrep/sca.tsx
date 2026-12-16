// Casos de prueba de .semgrep/sca.yml (`semgrep --test .semgrep`): cada «ruleid» debe
// detectarse y cada «ok» no. Prueba de que el ataque/regresión falla en CI (SEC-019).
import { createDecipheriv, timingSafeEqual } from "node:crypto";
import { exec, execFile } from "node:child_process";
import * as cp from "child_process";

declare const prisma: any, db: any, input: string, key: Buffer, iv: Buffer, log: any, provided: string, expectedSig: string;

export async function cases() {
  // ruleid: sca-raw-sql-unsafe
  await prisma.$queryRawUnsafe(`SELECT * FROM users WHERE name = '${input}'`);
  // ruleid: sca-raw-sql-unsafe
  await db.$executeRawUnsafe("DELETE FROM audit_logs WHERE id = " + input);
  // ok: sca-raw-sql-unsafe
  await prisma.$queryRaw`SELECT * FROM users WHERE name = ${input}`;

  // ruleid: sca-server-console
  console.log("usuario", input);
  // ok: sca-server-console
  log.info("auth.login", { requestId: "x" });

  // ruleid: sca-gcm-without-tag-length
  createDecipheriv("aes-256-gcm", key, iv);
  // ok: sca-gcm-without-tag-length
  createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });

  // ruleid: sca-eval
  eval(input);
  // ruleid: sca-eval
  new Function("return " + input);

  // ruleid: sca-math-random-security
  const token = Math.random().toString(36);

  // ruleid: sca-badge-code-direct-lookup
  await prisma.employee.findFirst({ where: { badgeCode: input } });

  const signature = provided;
  // ruleid: sca-secret-compare-with-equals
  if (signature === expectedSig) return token;
  // ok: sca-secret-compare-with-equals
  if (signature === null) return token;
  // ok: sca-secret-compare-with-equals
  timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig));

  // ruleid: sca-child-process-shell
  exec(`pg_dump ${input}`);
  // ruleid: sca-child-process-shell
  cp.execSync("ls " + input);
  // ok: sca-child-process-shell
  execFile("pg_dump", ["--format=custom", input]);
  // ok: sca-child-process-shell
  /^a(b)$/.exec(input);
}

export function View() {
  // ruleid: sca-dangerously-set-inner-html
  return <div dangerouslySetInnerHTML={{ __html: input }} />;
}
