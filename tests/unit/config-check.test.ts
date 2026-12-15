import { describe, expect, it } from "vitest";
import { checkConfig } from "@/lib/config-check";

const strong = { AUTH_SECRET: "q8Zr2Lw9vN4xK7pT1sB6yH3mC5dF0gJaXe", ENCRYPTION_KEY: "3q2+7wZb1Xv9kLmN0pQrStUvWxYz1234AbCdEfGhIjI=" };
const errors = (env: Record<string, string | undefined>) => checkConfig(env).filter((i) => i.level === "error").map((i) => i.key);

describe("validación de configuración al arranque (SEC-002)", () => {
  it("en producción rechaza los secretos de ejemplo del repositorio", () => {
    const env = { NODE_ENV: "production", AUTH_SECRET: "cambia-esto-por-un-secreto-largo-y-aleatorio", ENCRYPTION_KEY: "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=" };
    expect(errors(env)).toEqual(expect.arrayContaining(["AUTH_SECRET", "ENCRYPTION_KEY"]));
  });
  it("en producción rechaza secretos cortos, ausentes o iguales entre sí", () => {
    expect(errors({ NODE_ENV: "production", AUTH_SECRET: "corto", ENCRYPTION_KEY: strong.ENCRYPTION_KEY })).toContain("AUTH_SECRET");
    expect(errors({ NODE_ENV: "production", ENCRYPTION_KEY: strong.ENCRYPTION_KEY })).toContain("AUTH_SECRET");
    expect(errors({ NODE_ENV: "production", AUTH_SECRET: strong.AUTH_SECRET, ENCRYPTION_KEY: "abc" })).toContain("ENCRYPTION_KEY");
  });
  it("acepta secretos fuertes", () => {
    expect(errors({ NODE_ENV: "production", ...strong })).toEqual([]);
  });
  it("en desarrollo solo advierte", () => {
    expect(errors({ NODE_ENV: "development", AUTH_SECRET: "cambia-esto-por-un-secreto-largo-y-aleatorio", ENCRYPTION_KEY: strong.ENCRYPTION_KEY })).toEqual([]);
  });
  it("en el despliegue de producción exige contraseñas de BD, rol separado, HTTPS y Redis con contraseña", () => {
    const env = {
      NODE_ENV: "production",
      SCA_DEPLOYMENT: "production",
      ...strong,
      DATABASE_URL: "postgresql://sca:sca@postgres:5432/sca",
      MIGRATE_DATABASE_URL: "postgresql://sca:sca@postgres:5432/sca",
      AUTH_URL: "http://sca.ejemplo.mx",
      REDIS_URL: "redis://redis:6379",
    };
    expect(errors(env)).toEqual(expect.arrayContaining(["DATABASE_URL", "MIGRATE_DATABASE_URL", "AUTH_URL", "REDIS_URL"]));
    const ok = {
      ...env,
      DATABASE_URL: "postgresql://sca_app:Xk29-largo-y-aleatorio@postgres:5432/sca",
      MIGRATE_DATABASE_URL: "postgresql://sca_owner:Otro-29-largo-aleatorio@postgres:5432/sca",
      AUTH_URL: "https://sca.ejemplo.mx",
      REDIS_URL: "redis://:R3d1s-largo-aleatorio@redis:6379",
    };
    expect(errors(ok)).toEqual([]);
  });
  it("permite http solo en localhost", () => {
    expect(errors({ NODE_ENV: "production", SCA_DEPLOYMENT: "production", ...strong, AUTH_URL: "http://localhost:3000" })).toEqual([]);
  });
});
