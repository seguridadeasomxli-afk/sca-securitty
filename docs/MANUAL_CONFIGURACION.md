# Manual de configuración de módulos, catálogos y campos

Este manual es para quien administra el sistema: el **Superadministrador** y el **Responsable de
seguridad**. Explica cómo encender o apagar funciones por sitio, caseta, rol o usuario, cómo
ajustar los catálogos y cómo agregar datos a los formularios **sin programar**.

Diseño técnico y decisiones: `docs/CONFIGURACION_MODULOS.md` (D-056 a D-062).

> Las capturas salen de la base de demostración (`npm run db:seed`). Para regenerarlas:
> `CAPTURAS=1 npx playwright test tests/e2e/manual-capturas.spec.ts --trace off`.

## 1. Quién puede hacer qué

| Acción | Superadministrador | Responsable de seguridad | Auditor | Supervisor / oficial |
|---|---|---|---|---|
| Ver la configuración, historial y reporte | Sí | Sí (sus sitios) | Sí (solo lectura) | No |
| Cambiar módulos y acciones | Sí, todos los niveles | Sí, sitio y caseta de sus sitios | No | No |
| Aprobar solicitudes (doble aprobación) | Sí | Sí (no las propias) | No | No |
| Valores de catálogos y disponibilidad por caseta | Sí | Sí (sus sitios) | No | No |
| Crear catálogos y definir campos personalizados | Sí | No | No | No |
| Decidir dónde se pide un campo personalizado | Sí | Sí (sus sitios) | No | No |

Permisos: `config.view`, `config.manage`, `config.approve`, `config.build`. Todo cambio pide
**reautenticación reciente**, un **motivo** y queda en el historial y en la bitácora.

## 2. Cómo se decide si algo está disponible

Cada función (módulo) y cada acción dentro de ella tiene un estado por nivel:

```
Plataforma → Organización → Sitio → Caseta → Rol → Usuario
```

- **Heredado**: toma el valor del nivel de arriba. Sin configuración, **todo está activo**.
- **Activo** / **Inactivo**: fija el valor en ese nivel.
- Lo que un nivel superior **apaga**, un nivel inferior **no lo puede encender**.
- El nivel **Rol** solo restringe. El nivel **Usuario** solo puede devolver lo que su rol restringió
  (una excepción para una persona), nunca lo que apagó el sitio o la caseta.
- Además del estado, se puede fijar **vigencia** (desde / hasta) y **horario** (días y horas, en la
  zona del sitio).
- El permiso del rol sigue siendo necesario: la configuración agrega una segunda llave.

El servidor aplica estas reglas en cada pantalla, acción y API (respuesta 403 con el motivo), y
también al **sincronizar lo capturado sin conexión**: se valida contra la configuración vigente
**a la hora de captura**.

## 3. Matriz de módulos y acciones

**Administración → Módulos y acciones.** Elige el nivel y el objetivo (sitio, caseta, rol o
usuario). Cada fila es un módulo o acción con tres opciones: Heredado, Activo, Inactivo. La columna
"Efectivo" muestra el resultado ya resuelto; con "Vista previa" puedes ver cómo queda una caseta.

![Matriz de módulos de Mexicali · Caseta 3 · Carga](img/configuracion/01-matriz-modulos.png)

En la demo, **Mexicali · Caseta 3 · Carga** tiene **Acceso peatonal = Inactivo** ("Caseta exclusiva
de carga"). En esa caseta el oficial no ve los botones de entrada de personas:

![Caseta sin acceso peatonal](img/configuracion/09-caseta-sin-peatonal.png)

Al guardar:

1. Se muestra el **impacto**: cuántas casetas y usuarios se afectan y si hay registros abiertos.
2. Escribe el **motivo** (mínimo 5 caracteres).
3. Las tabletas abiertas se actualizan **solas en menos de 2 segundos** (canal en vivo).
4. Lo que ya estaba dentro se puede **cerrar** (salidas) aunque se apague la entrada.

Las acciones obligatorias del sistema (bitácora, inicio de sesión, entrega de turno…) no aparecen
como configurables.

### Horario

En la demo, **Tijuana · Caseta 2 · Entrada de carga** recibe carga solo de **06:00 a 22:00**. Fuera
de ese horario la pantalla de carga muestra el aviso y el servidor rechaza la entrada.

## 4. Historial y reversión

**Módulos y acciones → Historial.** Cada cambio guarda quién, cuándo, qué tenía antes, qué quedó y
por qué. El historial no se puede editar ni borrar. El botón **Revertir** crea un cambio nuevo que
devuelve el valor anterior (también pide motivo).

![Historial de cambios](img/configuracion/02-historial.png)

## 5. Plantillas y copiar configuración

**Módulos y acciones → Plantillas.** El sistema trae "Caseta peatonal", "Caseta de carga" y "Caseta
mixta"; puedes crear las tuyas. Desde la matriz se aplica una plantilla a una caseta o se **copia**
la configuración de otra caseta. Antes de aplicar se ve la lista de cambios.

![Plantillas](img/configuracion/03-plantillas.png)

## 6. Doble aprobación

En **Administración → Configuración (Parámetros)**, "Doble aprobación para desactivar módulos"
(«no» por omisión). Encendida, **desactivar** algo crea una **solicitud** que otra persona con
`config.approve` debe aprobar en **Módulos y acciones → Aprobaciones**. Nadie aprueba su propia
solicitud. Activar no requiere aprobación.

![Parámetros](img/configuracion/07-parametros.png)

## 7. Reporte

**Módulos y acciones → Excel / PDF.** Exporta la configuración efectiva por sitio y caseta con lo
que difiere del valor heredado. Pide reautenticación y queda en la bitácora.

## 8. Catálogos

**Operación → Catálogos.** Además de dar de alta valores:

- **Orden**: el campo "Orden" define cómo aparecen en las listas de la caseta.
- **Alcance**: un valor puede ser de **todos los sitios** o de **un sitio**.
- **Baja lógica**: un valor dado de baja deja de ofrecerse, pero los registros anteriores lo siguen
  mostrando. Nada se borra.
- **Disponibilidad por caseta**: limita qué valores se ofrecen en un sitio o en una caseta (por
  ejemplo, solo "Carga" y "Descarga" en una caseta de entrada). Se combina con el alcance del sitio.
- **Excel**: descarga la plantilla, llénala e impórtala; se valida cada fila y se informa qué
  renglones fallaron. También se exporta el catálogo completo.

![Disponibilidad por caseta](img/configuracion/04-disponibilidad-catalogo.png)

Los tipos de movimiento tienen un **comportamiento** (carga, descarga, dejar remolque…) que decide
las reglas de sellos e inspección; puedes crear tipos con otro nombre que se comporten como uno de
ellos. Los valores que el sistema necesita no se pueden dar de baja.

## 9. Catálogos personalizados (solo Superadministrador)

**Administración → Catálogos personalizados.** Crea catálogos nuevos sin programar:

1. **Clave** (minúsculas y guion bajo; no cambia después) y nombre.
2. **Alcance**: todos los sitios o por sitio.
3. **Jerarquía** opcional: cada valor elige un "padre" de otro catálogo (por ejemplo, Andenes →
   Cliente).
4. **Campos**: texto (longitud y formato), número (mínimo y máximo), fecha, lista (de otro catálogo)
   y sí/no; marca "dato personal" si aplica (se cifra).
5. Con valores capturados, la clave y el tipo de un campo ya no cambian (crea uno nuevo) y no se
   agregan campos obligatorios.

En la demo, **Andenes del cliente** (por sitio, hijo de **Clientes**) tiene los campos *Cliente*
(lista), *Capacidad (t)* (número 1–80) y *Refrigerado* (sí/no):

![Catálogo personalizado](img/configuracion/05-catalogo-personalizado.png)

Los **catálogos del sistema** (tipo de remolque, de sello, de documento, de empresa, de gafete y de
zona) cambian etiquetas, orden y valores disponibles de esas listas; sus valores base no se borran.

## 10. Campos personalizados en registros

**Administración → Campos personalizados.** Agrega datos a los formularios de entrada de personas,
de carga, de vehículos ligeros o de salida de utilitarios.

1. **Definir el campo** (Superadministrador): clave, etiqueta, tipo, validación, ayuda para el
   oficial, a qué tipos aplica (por ejemplo, solo **Proveedor**) y si es dato personal.
2. **Decidir dónde se pide** (Superadministrador o Responsable de seguridad): organización, sitio
   o caseta, con estado Activo / Inactivo / Heredado, **obligatorio** y orden. Igual que los
   módulos, lo apagado arriba no se enciende abajo; sin vinculación el campo no se pide.

![Campos personalizados](img/configuracion/06-campos-personalizados.png)

En la demo, **Orden de compra** (formato `OC-123456`) es obligatoria para **proveedores** en toda la
organización:

![Campo en la caseta](img/configuracion/08-caseta-campo-personalizado.png)

Qué pasa con los valores:

- Se validan **en el servidor**, también los capturados sin conexión (si al capturar el campo no
  era obligatorio, no se exige después).
- Cada registro guarda la **versión** del campo con que se capturó. Dar de baja un campo deja de
  pedirlo, pero los valores anteriores se siguen mostrando.
- Aparecen en el detalle del registro ("Datos adicionales") y se pueden **buscar** en Registros
  (campo adicional + valor exacto). Los datos personales no se buscan.
- **Datos personales**: se cifran, se muestran enmascarados, se entregan completos en una solicitud
  ARCO de acceso y se borran (quedan en blanco) al anonimizar o por retención.
- Un registro cerrado no permite cambiar sus valores (solo la anonimización).

## 11. Rendimiento

La configuración se lee con caché por versión (memoria del proceso → Redis → base de datos); un
cambio publica una versión nueva y todas las instancias la toman. Horario y vigencia se evalúan al
momento, sin invalidar nada. Medición con la base de demostración
(`tests/integration/config-performance.test.ts`, p95 de resolver todas las acciones de una caseta):

| Escenario | p95 |
|---|---|
| Sin caché (lectura de BD) | 6 ms |
| Caché en Redis (proceso recién iniciado) | 8 ms |
| Caché en memoria (caso normal) | 0.3 ms |
| Campos personalizados de un formulario | 18 ms |

Objetivo: < 100 ms. La prueba falla si se supera.

## 12. Preguntas frecuentes

**Apagué un módulo y el oficial todavía lo ve.** La tableta se actualiza en vivo; si estaba sin
conexión, se actualiza al reconectar. Aunque lo viera, el servidor rechaza la acción.

**¿Puedo encender en una caseta algo que el sitio tiene apagado?** No. Primero cámbialo en el sitio.

**¿Se pierde información al dar de baja un valor o un campo?** No. Todo es baja lógica; los
registros anteriores conservan lo que se capturó.

**¿Cómo agrego un módulo nuevo?** Los módulos y acciones nacen en el código (registro de módulos)
cuando se desarrolla una función nueva; desde aquí se configuran. Los catálogos y campos sí se
crean sin programar.
