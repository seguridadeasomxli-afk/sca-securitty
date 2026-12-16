import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import security from "eslint-plugin-security";

// eslint-config-next 16 publica configuración plana nativa (sin FlatCompat)
export default defineConfig([
  ...nextVitals,
  ...nextTs,
  // SEC-019 (D-S27): reglas de eslint-plugin-security; las que solo generan ruido en TypeScript
  // tipado (acceso por índice) se apagan y su riesgo lo cubren Semgrep y CodeQL.
  security.configs.recommended,
  {
    rules: {
      "security/detect-object-injection": "off",
      "security/detect-non-literal-fs-filename": "off",
      "security/detect-unsafe-regex": "error",
      "security/detect-eval-with-expression": "error",
      "security/detect-child-process": "error",
      "security/detect-possible-timing-attacks": "error",
      "security/detect-pseudoRandomBytes": "error",
      "security/detect-buffer-noassert": "error",
      "security/detect-new-buffer": "error",
      "security/detect-disable-mustache-escape": "error",
      "security/detect-no-csrf-before-method-override": "error",
      "security/detect-bidi-characters": "error",
      "security/detect-non-literal-require": "error",
      "security/detect-non-literal-regexp": "error",
    },
  },
  {
    // Pruebas y scripts de desarrollo: expresiones sobre archivos del propio repositorio
    files: ["tests/**", "scripts/**"],
    rules: { "security/detect-non-literal-regexp": "off", "security/detect-unsafe-regex": "off" },
  },
  {
    // Reglas nuevas de react-hooks 7 orientadas al React Compiler (no se usa). Quedan como aviso
    // y se atienden por componente; rules-of-hooks y exhaustive-deps siguen como antes (D-S17).
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
    },
  },
  globalIgnores([".next/**", "node_modules/**", "next-env.d.ts", "playwright-report/**", "test-results/**", ".semgrep/**", "deploy/backup/node_modules/**"]),
]);
