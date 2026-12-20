# Patio pensión y llamadas a andén

> Estado: **implementado** (etapas P1–P5, D-064). Diseño aprobado con sus 3 puntos (ver §7).
>
> Diferencias con la propuesta original:
> - Los sellos del patio pensión van en su propia tabla inmutable `pension_seals` (no en `seals`), porque `seals`
>   cuelga de un registro de acceso de carga y la pensión no crea registro de acceso (queda fuera del pase de lista).
> - Los tiempos de aviso son **globales** (Configuración → `dockCalls.notifyMinutes` = 10 y `dockCalls.entryMinutes` = 30),
>   no por sitio.

## 1. Problema
Las unidades de carga esperan turno en un **patio pensión**: un área **fuera del perímetro** de la planta, con su
propia caseta. Embarques decide cuándo y a qué andén entra cada unidad. Hoy el sistema no tiene patio pensión ni
llamadas a andén. Solo conoce:
- el patio interno de remolques (drop & hook);
- la entrada de carga por la caseta de carga.

## 2. Flujo propuesto
```
Llega la unidad ─► Caseta del patio pensión: registro completo (sin 17 puntos), sellos con foto
                       │
Embarques (monitor) ─► «Llamar a andén 5» (prioridad, nota)
                       │   (en vivo, sin recargar)
Caseta pensión ──────► ve la llamada ─► «Avisé al operador» ─► «Dar salida de pensión»
                       │
Caseta de carga ─────► busca placas/económico → «Llamada a andén 5 desde pensión»:
                       datos prellenados, sellos capturados a ciegas y comparados con los de pensión,
                       inspección de 17 puntos, entra con el andén ya asignado → llamada ATENDIDA
```
Puede esperar una **unidad con operador** (el operador la mueve) o un **remolque solo** (lo mueve el tracto de
patio/yarda, que se registra en la caseta de carga como cualquier tracto).

## 3. Qué ve y hace cada quien

### Embarques: nuevo «Monitor de embarques» (`/embarques`)
Solo ve su sitio y solo información operativa: no ve licencias ni identificaciones.
- **Patio pensión:** unidades y remolques en espera, con:
  - cargado o vacío, embarque, transportista;
  - tiempo de espera;
  - estado de su llamada.
- **En planta:** cargas dentro de la planta con su andén y el tiempo en andén.
- **Andenes:** cada andén aparece libre, ocupado o con una unidad ya llamada.
- **Acciones:**
  - **Llamar a andén:** se elige andén, prioridad (normal o urgente) y una nota para el guardia. Si el andén está
    ocupado o ya tiene una llamada, aparece un aviso y hay que confirmar.
  - **Cambiar andén** o **cancelar** la llamada mientras la unidad no salga del patio pensión.

### Guardia del patio pensión (pantalla de caseta)
- **Registrar llegada:**
  - operador y licencia (cifrada, como hoy);
  - transportista;
  - tracto y remolque o contenedor;
  - movimiento, operación y embarque;
  - cargado o vacío;
  - **sellos con foto**;
  - fotos.
  
  Se verifica la lista restringida, igual que en la caseta de carga (obligatorio).
- **Llamadas en vivo:** aparecen al instante, con aviso visual y sonoro, y las urgentes primero.
  - Botón **«Avisé al operador»** (o «Avisé a yarda», si es un remolque solo).
  - Botón **«Dar salida de pensión»**.
- **Inventario del patio pensión:** lo que hay en espera, con buscador.
- **Salida sin llamada:** cuando una unidad se retira sin entrar a la planta.

### Guardia de la caseta de carga
- Al buscar la unidad, el sistema avisa: «Llamada a andén 5 desde pensión (urgente)». La entrada se abre
  prellenada y el andén ya queda asignado.
- **Sellos:** el guardia los captura sin ver los esperados, como hoy (D-030). El sistema los compara contra los
  registrados en la pensión; si no coinciden, se genera una alerta crítica y aplica el bloqueo que ya existe.
- La inspección de 17 puntos se hace aquí.

### Avisos por tiempo
Se generan alertas, visibles en **Alertas** y en el monitor, cuando una unidad llamada:
- no ha sido avisada en **X min**;
- no ha entrado por la caseta de carga en **Y min**.

X y Y son parámetros por sitio. Propuesta: 10 y 30 minutos.

## 4. Datos (tablas nuevas)
- **`pension_stays`:** cada estancia en el patio pensión.
  - Datos de la unidad o remolque; tipo: con operador o remolque solo.
  - Estado: en pensión → llamada → salió a planta / se retiró.
  - Hora de llegada y de salida, y quién registró cada una.
- **`dock_calls`:** cada llamada a andén.
  - Andén, prioridad y nota; quién la pidió.
  - Estado: pendiente → avisada → en camino → atendida / cancelada.
  - Hora de cada paso y la entrada de carga que la atendió.
- **Sellos:** la tabla de sellos actual, con la nueva fase «llegada a pensión».
- **Patio pensión:** una caseta de tipo «Patio pensión» dentro del mismo sitio (en Administración → Casetas).

## 5. Seguridad (las mismas reglas de hoy)
- **Rol nuevo «Embarques»** con permisos mínimos:
  - `shipping.view`: ver el monitor de embarques;
  - `dockcall.request`: llamar, cambiar y cancelar.
- **Permisos nuevos para oficiales:**
  - `pension.entry.create`: registrar llegada y salida de pensión;
  - `dockcall.attend`: avisar y dar salida.
- **Módulos:** se agregan dos módulos nuevos al registro, «Patio pensión» y «Llamadas a andén».
  - Los sellos de pensión son obligatorios (CTPAT).
  - **Nacen apagados:** ningún sitio cambia su operación hasta que se activen en Módulos y acciones.
- **Sitio:** las tablas nuevas tienen RLS por sitio (`site_scope` + `FORCE RLS`). Todas las consultas se limitan al
  sitio del usuario.
- **Bitácora:** cada acción queda en la auditoría encadenada, también cada cambio de andén y cada cancelación.
- **Datos personales:** la licencia va cifrada y enmascarada. Embarques nunca ve datos personales.
- **Otras reglas que ya existen:**
  - acciones de caseta con validación de módulo;
  - cuotas por usuario;
  - tableta registrada para oficiales;
  - tiempo real por el bus existente.
- **Pruebas:**
  - IDOR: un usuario de otro sitio no puede llamar ni atender, y se verifica que la BD quede sin cambios;
  - matriz de autorización con el rol nuevo;
  - recorrido E2E completo;
  - regeneración de los documentos de seguridad.
- **Sin conexión:** la caseta del patio pensión necesita conexión, igual que la de carga hoy. Solo personas se
  encolan sin red.

## 6. Etapas de trabajo
| Etapa | Contenido |
|---|---|
| P1 | Tablas, migración, RLS, permisos, rol Embarques, módulos (apagados), seed de demo (patio pensión en Mexicali) |
| P2 | Caseta del patio pensión: llegada con sellos, inventario, salida sin llamada |
| P3 | Monitor de embarques: pensión, en planta, andenes; llamar / cambiar / cancelar / prioridad / nota |
| P4 | Llamadas en vivo en la caseta pensión, avisar y dar salida; caseta de carga prellenada con comparación de sellos; alertas por tiempo |
| P5 | Pruebas (unitarias, integración, seguridad, E2E), manuales, documentos de seguridad |

Cada etapa se prueba completa (unitarias, integración, seguridad y E2E) antes de pasar a la siguiente, para no
romper nada de lo existente.

## 7. Puntos confirmados (aprobados)
1. Las personas en el patio pensión están **fuera de la planta**, así que **no entran al pase de lista de
   evacuación** de la planta. ✅
2. Tiempos de aviso por defecto: 10 min para «avisado» y 30 min para entrar por la caseta de carga. ✅ (globales)
3. Usuario de demo nuevo: `embarques.mxl` (rol Embarques, sitio Mexicali). ✅
