# Pruebas de carga

`sca.k6.js` reproduce 2× el pico de diseño (500 usuarios simultáneos → 1 000) con una rampa de 17
minutos. Criterios de aceptación (umbrales en el script): errores < 1 %, p95 de páginas < 1.5 s,
p95 de APIs y del monitor < 800 ms. Úsalo **solo contra staging** con datos ficticios.

```bash
k6 run -e BASE_URL=https://demo-staging.scasystem.mx tests/carga/sca.k6.js
```

Con sesiones de usuarios de carga (una cookie por línea en `sesiones.txt`, que **no** se versiona)
se agrega la operación autenticada (monitor cada 20 s, registros y alertas). Guarda el resumen
(`--summary-export resultados.json`) como evidencia en `security/EVIDENCIAS/`.
