# Manual rápido de caseta · SCA

Guía para oficiales de caseta. Pensada para tableta; también funciona en PC.
Ante cualquier duda de seguridad, **llame a su supervisor antes de dejar pasar a alguien**.

---

## 1. Iniciar el turno

1. Abra **SCA** desde el ícono de la pantalla de inicio en la **tableta registrada de su
   caseta** (arriba del formulario verá «Tableta registrada: …») e inicie sesión con su usuario
   y su **PIN de caseta** de 6 dígitos (o su contraseña). Los oficiales **solo pueden entrar
   desde una tableta registrada**; si aparece «Los oficiales de caseta solo pueden iniciar
   sesión desde una tableta registrada», avise a su supervisor.
   - El PIN se define en **Mi perfil y seguridad → PIN de caseta** (pide su contraseña). Tras
     5 PIN equivocados se bloquea: entre con su contraseña y defina otro, o pida al supervisor
     que lo restablezca.
2. Si tiene más de una caseta asignada, elija la caseta donde está.
3. Revise arriba a la derecha el **indicador de conexión**:
   - 🟢 **En línea**: todo normal.
   - 🟠 **N pendientes**: hay registros guardados en la tableta que aún no llegan al servidor.
   - 🔴 **Sin conexión**: no hay internet; puede seguir registrando personas (ver §8).
4. La sesión se cierra sola tras **15 minutos sin uso**. Al terminar, cierre sesión
   (**Salir**).

## 2. La pantalla de caseta

- **Barra de búsqueda / escaneo** (arriba): escanee un gafete, QR de cita, placas, número
  económico, remolque, contenedor o ID de embarque, o escriba un nombre. El sistema le dice
  qué encontró y qué hacer. Por **número de identificación o licencia** solo encuentra el
  número **completo** (por protección de datos se guarda cifrado); para buscar por partes use
  el nombre. En las listas el número se muestra enmascarado (`••••1234`).
- **Entrada**, **Registrar salida**, **Entrada vehículo**, **Entrada carga**: botones grandes.
- **Dentro ahora**: quién está en el sitio, con su hora de entrada.
- **Patio**, **Novedades del turno**, **Entrega de turno**, **Evacuación**, **Pendientes**.

## 3. Empleados (2 toques)

1. Escanee el gafete del empleado (o escriba su número, p. ej. `MXL-0001`).
2. Toque **Registrar entrada** (o **Registrar salida** si ya estaba dentro).

Si el sistema muestra un **aviso en rojo** (empleado dado de baja, gafete bloqueado,
documento vencido, lista restringida) **no deje pasar** y avise al supervisor.

## 4. Visitantes, contratistas y proveedores (< 60 s)

1. **Entrada** → **Visitante / contratista / proveedor**. Si trae **QR de cita**, escanéelo:
   el formulario se llena solo.
2. Tipo de persona, nombre completo, tipo y número de identificación (si ya vino antes, se
   autocompleta).
3. **Foto de la persona** y **foto de la identificación** (botón de cámara).
4. Empresa, **a quién visita** (anfitrión), motivo y quién autoriza.
5. Elija un **gafete disponible** y anote pertenencias (laptop, herramienta) si las hay.
6. Pida que **lea el reglamento y el aviso de privacidad** y que **firme** en la pantalla.
7. **Registrar entrada**. El anfitrión recibe un aviso de llegada.

**Lista restringida:**
- *Acceso negado*: no deje pasar. Ya se generó una alerta crítica; avise al supervisor.
- *Requiere supervisor*: el supervisor debe venir a la caseta y capturar su usuario,
  contraseña y una justificación en la misma pantalla. Usted **no** puede autorizarlo.

## 5. Salida de personas

1. Escanee el gafete o búsquelo en **Dentro ahora** → **Registrar salida**.
2. Confirme que **devolvió el gafete** y revise las **pertenencias declaradas** al entrar.
3. **Registrar salida**. Si no devolvió el gafete, márquelo: quedará una alerta.

## 6. Vehículos ligeros y utilitarios

- **Entrada vehículo** → categoría, **placas** (se autocompleta si ya vino), conductor
  (gafete del empleado o persona ya registrada) y **foto**.
- **Salida**: escriba las placas en la búsqueda o use **Registrar salida**.
- **Utilitario (sale de la empresa):** **Salida de utilitario** con km, combustible, destino,
  responsable, autorización y hora estimada de regreso. Al **regresar**, capture km y
  combustible. Si llega tarde se genera alerta automática.

## 7. Transporte de carga

### Entrada
1. **Entrada carga**: licencia federal del chofer, **foto del chofer**, transportista,
   tracto y remolque/contenedor.
2. Movimiento (carga, descarga, vacío…), operación e ID de embarque.
3. Si viene **cargada**: capture cada **sello** con su **foto**.
4. **Inspección de 17 puntos** (CTPAT): revise cada punto. Puede usar *Marcar pendientes
   como «Bien»* solo **después** de revisar físicamente. Cualquier punto con falla requiere
   comentario y foto.

### Andén
En la unidad: asigne andén → **Registrar llegada** → al terminar, **Liberar de andén**
capturando los sellos nuevos con foto.

### Salida
1. **Registrar salida** y capture los **números de sello que ve físicamente**. El sistema
   nunca le muestra los sellos esperados: escriba lo que lee en el sello.
2. Si no coinciden aparece **SALIDA BLOQUEADA**: **no deje salir la unidad**. Se avisa al
   supervisor, que puede liberarla en caseta (con su contraseña) o a distancia. Si la libera a
   distancia verá «Salida liberada a distancia» y podrá registrar la salida.
3. **Drop & hook:** si el tracto deja el remolque, elija «Deja remolque y sale solo»; el
   remolque queda en **Patio**. Para engancharlo después: «Engancha remolque del patio».

### Unidad llamada desde el patio pensión
En la pantalla de carga aparece **«En camino desde el patio pensión»** con las unidades que Embarques llamó y que ya
salieron de la pensión. Toque la unidad: la entrada se llena sola (chofer, transportista, tracto, remolque, movimiento,
embarque y el **andén llamado**, que no se puede cambiar). También puede buscar las placas o el económico del tracto en
*Entrada carga* y verá el aviso «Esta unidad viene llamada a … desde el patio pensión».
- **Capture los sellos que ve físicamente**: el sistema no le muestra los que se registraron en la pensión. Si no
  coinciden, el sistema bloquea la salida y avisa al supervisor.
- Haga la inspección de 17 puntos como en cualquier entrada.
- Si las placas no coinciden con las de la llamada, el sistema no deja registrar: verifique la unidad.

## 8. Sin internet (modo sin conexión)

Cuando el indicador muestra 🔴 **Sin conexión** puede seguir registrando:

| Se puede sin conexión | Requiere conexión |
|---|---|
| Entrada y salida de empleados | Vehículos ligeros y utilitarios |
| Entrada y salida de visitantes, contratistas y proveedores | Carga, sellos e inspección |
| | Evacuación, entrega de turno |

- Al registrar verá **«Sin conexión: … se guardó cifrado en la tableta y se enviará al reconectar»**.
  Solo las tabletas registradas guardan registros sin conexión; en otro equipo verá un aviso
  de que no se pudo guardar. Se envía solo al volver la conexión (cada
  30 segundos se reintenta) y **no se duplica** aunque se envíe dos veces.
- Se guarda la **hora real** en que usted registró, no la hora en que se sincronizó.
- **No cierre sesión ni cambie de usuario** con registros pendientes: quedan cifrados y solo
  quien los capturó puede verlos y enviarlos. Si la sesión vence, inicie sesión otra vez con el
  **mismo usuario en la misma tableta**.
- La hora de captura solo se acepta si la tableta realmente estuvo sin conexión en ese
  momento. Si un registro tarda más de 15 minutos en llegar, el supervisor recibe un aviso para
  revisarlo (es normal tras un corte largo).
- Sin conexión la tableta **no puede revisar la lista restringida actualizada**. Si al
  sincronizar resulta que la persona estaba restringida o con documento vencido, el sistema
  crea una **alerta para el supervisor**, que deberá localizarla.
- En **Pendientes** (toque el indicador) ve lo que falta por enviar. Si algún registro queda
  en **conflicto** (p. ej. gafete ya asignado), léalo, corrija con el supervisor y use
  **Reintentar** o **Descartar**.
- Los registros con más de **72 horas** sin sincronizar ya no se aceptan: avise a sistemas.

## 9. Novedades y entrega de turno

- **Novedades del turno**: anote cualquier incidente (texto y fotos) en cuanto ocurra.
- **Entrega de turno**: revise el resumen (personas dentro, gafetes fuera, unidades en patio,
  alertas abiertas), firme, y quien recibe captura **su** usuario, contraseña y firma.

## 10. Evacuación

1. **Evacuación** → **Iniciar evacuación**. Aparece la lista de todas las personas dentro.
2. En el punto de reunión marque **Presente** o **No localizado**. Varias tabletas pueden
   pasar lista al mismo tiempo; se sincroniza sola.
3. Al terminar: **Cerrar evacuación** con notas. El supervisor puede imprimir el PDF.

## 11. Buenas prácticas

- Nunca comparta su usuario ni su contraseña. Todo queda registrado a su nombre.
- Las fotos deben mostrar claramente la cara y la identificación completa.
- Un registro cerrado **no se puede corregir** en caseta: pida al supervisor una
  **enmienda** desde *Registros de acceso*.
- Si la tableta falla, anote en papel (nombre, identificación, hora, gafete) y capture en
  cuanto se restablezca; avise al supervisor.
- Al escanear un gafete, **compare el nombre y número en pantalla con la persona**. Si
  aparece «Gafete no válido» o «Este gafete fue reemplazado», no permita el acceso con ese
  gafete: reténgalo, identifique a la persona con su número de empleado o identificación y
  avise al supervisor (seguridad recibe una alerta).

## 12. Patio pensión (caseta fuera de la planta)
La caseta del patio pensión registra las unidades que esperan turno fuera de la planta. **No se hace la inspección de
17 puntos** y las personas en pensión **no cuentan** en el pase de lista de evacuación de la planta.

### Llegada
1. **Patio pensión → Registrar llegada.** Al final toque **Registrar llegada al patio pensión**. Elija *Unidad con operador* o *Remolque solo*.
2. Capture chofer (licencia federal y **foto**), transportista, tracto y remolque, movimiento, operación, embarque y la
   ubicación en el patio.
3. Si viene **cargada**, capture cada **sello con su foto** (al menos uno). Estos sellos se compararán después en la
   caseta de carga.
4. La lista restringida aplica igual que en la planta: si pide supervisor, este autoriza en la misma pantalla.

### Llamadas de Embarques
- En la pantalla del patio pensión aparece el recuadro de **llamadas** en vivo, con un aviso sonoro. Las **urgentes**
  van primero y muestran la nota de Embarques.
- Busque al operador y dígale a qué **andén** debe ir. Toque **«Avisé al operador»** (o «Avisé a yarda» si es remolque solo).
- Cuando la unidad salga, toque **«Dar salida de pensión»**. La unidad aparece en la caseta de carga como «En camino».
- Si Embarques cambia el andén, la llamada vuelve a aparecer: avise de nuevo al operador.
- Si tarda más de 10 minutos en avisar, o la unidad no entra a planta en 30 minutos, el supervisor recibe una alerta.

### Salida sin llamada
Si la unidad se va sin entrar a planta: abra la unidad → **Registrar salida del patio pensión** y escriba el motivo. Si tenía una llamada
activa, se cancela.
