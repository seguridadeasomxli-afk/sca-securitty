// Ajustes para desplegar en AWS (docs/despliegue): S3 con rol de tarea y identidad de prueba
// de respaldos desde un secreto, más la forma de los archivos de infraestructura.
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { s3ClientConfig } from "@/lib/storage-s3-config";

type Respaldo = {
  materializeRestoreIdentity: (env: Record<string, string | undefined>, config: { workDir: string; restoreIdentityFile: string }) => Promise<string>;
};
const RESPALDO = "../../deploy/backup/respaldo.mjs";
const loadRespaldo = () => import(/* @vite-ignore */ RESPALDO) as Promise<Respaldo>;

describe("s3ClientConfig", () => {
  it("sin llaves estáticas usa la cadena de credenciales del SDK (rol de tarea)", () => {
    const c = s3ClientConfig({ S3_REGION: "mx-central-1", S3_FORCE_PATH_STYLE: "false" });
    expect(c).not.toHaveProperty("credentials");
    expect(c.forcePathStyle).toBe(false);
    expect(c.endpoint).toBeUndefined();
    expect(c.region).toBe("mx-central-1");
  });

  it("con llaves estáticas las usa (MinIO, proveedores compatibles)", () => {
    const c = s3ClientConfig({ S3_ACCESS_KEY: "AK", S3_SECRET_KEY: "SK", S3_ENDPOINT: "http://minio:9000" });
    expect(c).toMatchObject({ credentials: { accessKeyId: "AK", secretAccessKey: "SK" }, forcePathStyle: true, endpoint: "http://minio:9000" });
  });
});

describe("identidad de prueba de respaldos por variable (ECS)", () => {
  it("se escribe a un archivo 0600 y se quita del entorno", async () => {
    const { materializeRestoreIdentity } = await loadRespaldo();
    const workDir = mkdtempSync(join(tmpdir(), "sca-bkp-"));
    const env: Record<string, string> = { BACKUP_RESTORE_IDENTITY: "AGE-SECRET-KEY-1PRUEBA" };
    const config = { workDir, restoreIdentityFile: "" };
    const file = await materializeRestoreIdentity(env, config);
    expect(file).toBe(join(workDir, "identidad-prueba.txt"));
    expect(readFileSync(file, "utf8")).toContain("AGE-SECRET-KEY-1PRUEBA");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(env.BACKUP_RESTORE_IDENTITY).toBeUndefined();
  });

  it("rechaza valores que no son identidad age", async () => {
    const { materializeRestoreIdentity } = await loadRespaldo();
    await expect(materializeRestoreIdentity({ BACKUP_RESTORE_IDENTITY: "age1publica" }, { workDir: tmpdir(), restoreIdentityFile: "" })).rejects.toThrow(/identidad age/);
  });
});

describe("archivos de despliegue", () => {
  const root = join(__dirname, "../..");
  const read = (p: string) => readFileSync(join(root, p), "utf8");

  it("existen los entregables de despliegue", () => {
    for (const p of [
      "docs/despliegue/00_RESUMEN_EJECUTIVO.md",
      "docs/despliegue/01_GUIA_PASO_A_PASO.md",
      "docs/despliegue/ARQUITECTURA.md",
      "docs/despliegue/INVENTARIO_SERVICIOS.md",
      "docs/despliegue/COSTOS.md",
      "docs/despliegue/CHECKLIST_GO_LIVE.md",
      "infra/terraform/README.md",
      "infra/ansible/site.yml",
      ".github/workflows/deploy.yml",
      "scripts/healthcheck.sh",
      "scripts/rotate-secrets.sh",
    ]) expect(existsSync(join(root, p)), p).toBe(true);
  });

  it("Terraform no trae secretos ni estado local versionado", () => {
    const tf = read("infra/terraform/environments/produccion/main.tf");
    expect(tf).toMatch(/backend "s3"/);
    expect(tf).toMatch(/use_lockfile\s*=\s*true/);
    expect(tf).toMatch(/encrypt\s*=\s*true/);
    expect(read(".gitignore")).toMatch(/\.terraform\//);
    expect(read(".gitignore")).toMatch(/\*\.tfstate/);
  });

  it("la tarea de la app no recibe la contraseña del dueño del esquema", () => {
    const celda = read("infra/terraform/modules/celda/main.tf");
    const app = celda.slice(celda.indexOf('resource "aws_ecs_task_definition" "app"'), celda.indexOf('resource "aws_ecs_task_definition" "migrar"'));
    expect(app).not.toMatch(/MIGRATE_DATABASE_URL/);
    expect(app).toMatch(/SCA_SKIP_MIGRATIONS/);
  });

  it("el despliegue a producción exige aprobación y verifica la firma", () => {
    const wf = read(".github/workflows/deploy.yml");
    expect(wf).toMatch(/environment:\s*\n?\s*name:\s*produccion/);
    expect(wf).toMatch(/infra\/scripts\/ci-desplegar\.sh/);
    expect(read("infra/scripts/ci-desplegar.sh")).toMatch(/cosign verify/);
  });
});
