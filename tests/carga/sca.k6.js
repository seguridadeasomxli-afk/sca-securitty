// Prueba de carga del SCA con k6 (docs/despliegue/CHECKLIST_GO_LIVE.md: 2× el pico esperado).
// Pico de diseño: 500 usuarios simultáneos (5 clientes, 50 sitios, 100 casetas) → prueba con 1 000.
//
//   k6 run -e BASE_URL=https://demo-staging.scasystem.mx tests/carga/sca.k6.js
//   k6 run -e BASE_URL=… -e PICO=500 -e SESIONES=sesiones.txt tests/carga/sca.k6.js
//
// SOLO contra staging (o una instalación de prueba): nunca contra producción de un cliente.
// SESIONES: archivo con una cookie de sesión por línea (usuarios de carga del sitio de prueba,
// p. ej. "sca.session=…"); sin él solo corre la parte pública. Cada usuario virtual usa su propia
// sesión para no chocar con los límites por usuario (D-S21).
import http from "k6/http";
import { check, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";
import { SharedArray } from "k6/data";

const BASE = (__ENV.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const PICO = Number(__ENV.PICO || 500);
const OBJETIVO = PICO * 2;
const sesiones = new SharedArray("sesiones", () =>
  __ENV.SESIONES ? open(__ENV.SESIONES).split("\n").map((l) => l.trim()).filter(Boolean) : [],
);

const errores = new Rate("errores");
const monitor = new Trend("monitor_ms", true);

// RAPIDA=1: misma forma en ~1 minuto, para comprobar el script antes de la corrida real
const rampa = (max) => __ENV.RAPIDA ? [
  { duration: "15s", target: Math.round(max * 0.5) },
  { duration: "30s", target: max },
  { duration: "10s", target: 0 },
] : [
  { duration: "2m", target: Math.round(max * 0.25) },
  { duration: "3m", target: Math.round(max * 0.5) }, // pico normal
  { duration: "5m", target: max }, // 2× pico (cambio de turno en todas las casetas a la vez)
  { duration: "5m", target: max },
  { duration: "2m", target: 0 },
];

export const options = {
  scenarios: {
    publico: { executor: "ramping-vus", exec: "publico", stages: rampa(sesiones.length ? Math.round(OBJETIVO * 0.2) : OBJETIVO) },
    ...(sesiones.length
      ? { operacion: { executor: "ramping-vus", exec: "operacion", stages: rampa(Math.round(OBJETIVO * 0.8)) } }
      : {}),
  },
  thresholds: {
    errores: ["rate<0.01"],
    "http_req_duration{tipo:pagina}": ["p(95)<1500"],
    "http_req_duration{tipo:api}": ["p(95)<800"],
    monitor_ms: ["p(95)<800"],
  },
  summaryTrendStats: ["avg", "p(90)", "p(95)", "p(99)", "max"],
};

const ok = (r, esperado = 200) => {
  const bien = check(r, { [`estado ${esperado}`]: (x) => x.status === esperado });
  errores.add(!bien);
  return bien;
};

// Páginas públicas: login, salud y recursos estáticos (lo que reciben visitantes y equipos nuevos)
export function publico() {
  ok(http.get(`${BASE}/api/health`, { tags: { tipo: "api" } }));
  ok(http.get(`${BASE}/login`, { tags: { tipo: "pagina" } }));
  sleep(5 + Math.random() * 10);
}

// Operación autenticada: monitor en vivo (cada 20 s, como la pantalla), registros y alertas
export function operacion() {
  const cookie = sesiones[(__VU - 1) % sesiones.length];
  const params = (tipo) => ({ headers: { Cookie: cookie }, tags: { tipo }, redirects: 0 });
  const r = http.get(`${BASE}/api/monitor`, params("api"));
  monitor.add(r.timings.duration);
  ok(r);
  if (Math.random() < 0.3) ok(http.get(`${BASE}/registros`, params("pagina")));
  if (Math.random() < 0.2) ok(http.get(`${BASE}/alertas`, params("pagina")));
  sleep(20);
}
