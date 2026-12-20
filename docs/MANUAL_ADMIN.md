# Manual de administración · SCA

Para Superadministrador, Responsable de Seguridad y Supervisores. Cada opción del menú
aparece solo si el rol tiene el permiso indicado entre paréntesis.

---

## 1. Primeros pasos en una instalación nueva

1. Despliegue el sistema (README › *Despliegue en producción*). **No** cargue el seed de demo
   en producción.
2. Cree la estructura base y el primer superadministrador (README › *Primer arranque*):
   ```bash
   docker compose run --rm -e ADMIN_USERNAME=admin -e ADMIN_EMAIL=admin@su-empresa.mx \
     -e ADMIN_PASSWORD='Contraseña-Segura-1' tools npm run db:bootstrap
   ```
   Inicie sesión: el sistema le pedirá **inscribir un segundo factor** (app de autenticación o passkey) y generar sus códigos de recuperación antes de continuar. (En la demo use `superadmin`; el código aparece en pantalla.)
3. Configure, en este orden: **Sitios → Zonas → Andenes → Casetas → Dispositivos → Turnos**
   (en *Catálogos*), luego **Usuarios**, **Empleados**, **Empresas**, **Gafetes** y
   **Configuración** (§6).

## 2. Usuarios, roles y permisos

> **Confirmación de identidad (SEC-021).** Las acciones sensibles (cambiar permisos o usuarios,
> configuración, lista restringida, liberación remota, enmiendas, privacidad, revocar tabletas y
> toda exportación) piden confirmar tu identidad si pasaron más de 15 minutos desde que entraste
> o confirmaste: passkey, o contraseña + código de tu app. Tras 6 intentos fallidos la sesión se
> cierra y se genera una alerta de seguridad. Si la confirmación venció al enviar un formulario,
> vuelve a capturarlo después de confirmar.

- **Usuarios** (`users.manage`): alta, baja lógica, restablecer contraseña, desbloquear,
  asignar rol, sitios y casetas. Un oficial solo ve las casetas asignadas.
- **Roles y permisos** (`roles.manage`): roles por defecto — Superadministrador,
  Responsable de Seguridad, Supervisor de turno, Oficial de caseta, Anfitrión, Auditor. Puede
  crear roles nuevos combinando permisos; los cambios aplican en la siguiente petición del
  usuario.
- **Bloqueo progresivo:** tras 5 intentos fallidos desde un mismo equipo hay que esperar 30 s,
  y la espera se duplica con cada fallo (máx. 15 min). Con 10 fallos desde cualquier equipo
  la cuenta queda en espera (máx. 30 min) y los superadministradores reciben la alerta de
  seguridad «Cuenta bloqueada»; con 20 fallos de una misma IP contra distintos usuarios se
  alerta «Posible fuerza bruta». **Desbloquear** en Usuarios elimina la espera. El mensaje
  de error es siempre el mismo para no revelar qué usuarios existen.
- **Contraseñas:** mínimo 12 caracteres, sin reglas de mayúsculas/símbolos (se recomiendan
  frases), sin caducidad periódica. Se rechazan contraseñas filtradas o comunes y las que
  contienen el nombre o usuario. Cámbiela solo si sospecha que se comprometió.
- El cierre por inactividad se define por rol (Oficial de caseta: 15 min; por defecto 30 min);
  toda sesión vence a las **12 horas** de iniciada, aunque se esté usando.
- **Sesiones:** cada persona ve sus equipos con sesión abierta en *Mi perfil › Sesiones
  activas* y puede cerrarlos. En **Usuarios › (persona) › Cerrar sesiones** el administrador
  expulsa a alguien de inmediato (p. ej. tableta extraviada). Cambiar contraseña, rol, dar de
  baja o restablecer 2FA también cierra sus sesiones.
- **Segundo factor obligatorio** para Superadministrador, Responsable de Seguridad,
  Supervisor, Auditor y cualquier rol nuevo; quien no lo tenga solo puede ver la pantalla de
  inscripción. Opcional para Anfitrión; los guardias usarán tableta registrada + PIN.
  Métodos: app TOTP (cada código sirve una vez), passkeys/llaves FIDO2 y 10 códigos de
  recuperación de un solo uso. Los supervisores necesitan la **app TOTP** para autorizar en
  caseta (la passkey no funciona en la tableta del guardia).
- Si alguien pierde su teléfono y sus códigos: **Usuarios › Restablecer 2FA** borra todos sus
  factores (genera alerta de seguridad) y al entrar deberá inscribirse de nuevo.
- Un usuario por persona.

## 3. Catálogos (`catalogs.view` / `catalogs.manage`)

Sitios (con zona horaria), zonas internas, andenes, casetas, dispositivos, turnos, empresas,
documentos con vigencia (SUA, REPSE, seguros…), empleados (importación por Excel con
plantilla), visitantes/contratistas/proveedores, choferes, vehículos, remolques y contenedores,
niveles de acceso, inventario de gafetes, tipos de identificación, motivos de visita, tipos de
movimiento y de operación, y **límites de sobreestancia** por tipo de persona/vehículo.

Las bajas son lógicas: el histórico conserva la referencia.

## 4. Lista restringida (`blacklist.view` / `blacklist.manage`)

Cada entrada tiene persona/identificación/placas, motivo, vigencia y **acción**:
- **Bloquear**: la caseta niega el acceso y se genera alerta crítica.
- **Requiere supervisor**: solo pasa con credenciales del supervisor en caseta y justificación.

Toda coincidencia queda en *Alertas* y en la auditoría.

## 5. Operación diaria del supervisor

- **Monitor en vivo** (`monitor.view`): ocupación por tipo, carga en sitio, patio, alertas
  abiertas, actualizado en tiempo real (SSE). Active el sonido para alertas nuevas.
- **Alertas** (`alerts.view` / `alerts.manage`): *Atender* (quién y cuándo) → *Resolver* con
  nota. Las salidas de carga bloqueadas por sellos/inspección se pueden **liberar a distancia**
  con justificación. Los avisos por correo dependen de *Configuración* y de `SMTP_HOST`.
- **Evacuación** (`muster.run`): pase de lista simultáneo y PDF.
- **Registros de acceso** (`records.view`): búsqueda, fotos, firmas, historial de auditoría
  de cada registro. Los registros capturados sin conexión indican «capturado sin conexión,
  sincronizado …».

### Alertas de sincronización sin conexión (D-048)
Si una caseta registró sin internet a alguien que resultó estar en la lista restringida o con
documento vencido, al sincronizar se crea una alerta **crítica/alta** con la indicación de
**localizar a la persona**. Si dos tabletas asignaron el mismo gafete sin conexión, el segundo
registro queda sin gafete y con alerta media: asigne uno nuevo.

## 6. Configuración (`settings.manage`)

| Ajuste | Por defecto | Efecto |
|---|---|---|
| Purgar fotos de identificación de visitantes después de (días) | 90 | Retención (§8) |
| Purgar fotografías de visitantes después de (días) | 365 | Retención (§8) |
| Conservar registros de acceso (años) | 5 | Después se anonimizan (§8) |
| Correos para alertas críticas | — | Destinatarios de avisos |
| Severidad mínima para avisar por correo | Alta | Filtra avisos |
| Minutos para alertar visitante sin anfitrión confirmado | 30 | Alerta por tiempo |
| Versión vigente del aviso de privacidad / texto | — | Lo que firma el visitante en caseta |
| Minutos para alertar una llamada a andén sin aviso al operador | 10 | Alerta `DOCK_CALL_OVERDUE` (§15); **global**, aplica a todos los sitios |
| Minutos para alertar una unidad llamada que no entra por la caseta de carga | 30 | Alerta `DOCK_CALL_OVERDUE` (§15); **global** |

Cada entrada guarda la versión del aviso que aceptó la persona.

## 7. Enmiendas de registros cerrados (`record.edit.closed`, D-051)

Un registro cerrado **no se edita**: se enmienda con doble control.

1. En *Registros de acceso* abra el registro → tarjeta **Enmiendas** → **Solicitar enmienda**.
2. Cambie solo lo necesario (hora de entrada/salida, gafete devuelto, empresa, notas) y
   escriba la justificación.
3. **Otro usuario** con el mismo permiso la **aprueba** o **rechaza**. Quien la solicita no
   puede aprobarla.
4. Al aprobar se verifica que el registro no haya cambiado desde la solicitud, se aplica y
   queda en auditoría (`AMEND_REQUEST`, `AMEND`, `AMEND_REJECT`) con valores antes/después.

## 8. Privacidad y datos personales (`privacy.manage`, D-049/D-050)

**Retención automática.** Cada hora el sistema:
- borra las **fotos de identificación** de visitantes con más de *N* días (90);
- borra las **fotografías** de visitantes con más de *N* días (365);
- **anonimiza** los registros de acceso con más de *N* años (5).

Las fotografías se guardan sin metadatos (ubicación GPS, equipo) y las identificaciones se
muestran con una marca de agua con tu usuario y la hora; cada vista queda en Auditoría
(`EVIDENCE_VIEW`). Un enlace de imagen copiado no funciona en otra cuenta ni después de 5 minutos.
Las evidencias purgadas siguen listadas como «purgada» (sin archivo). *Privacidad (ARCO)*
muestra la última purga y permite **Aplicar retención ahora**. Cada purga con cambios queda en
auditoría (`PURGE`).

**Solicitudes ARCO** (visitantes, contratistas, proveedores, choferes):
- **Acceso**: busque al titular → **Exportar datos (acceso)** descarga un JSON con sus datos,
  accesos y evidencias. Queda auditado (`EXPORT`).
- **Cancelación / oposición**: **Anonimizar** con folio y motivo. Reemplaza nombre,
  identificación, contacto y fotos; los registros quedan para estadística como «Persona
  anonimizada». **No se permite** si la persona está dentro del sitio o en la lista restringida
  vigente.
- **Rectificación**: desde el catálogo de visitantes (datos actuales) o con una enmienda
  (registros cerrados).
- La **bitácora de auditoría no se modifica** nunca (obligación legal de trazabilidad).

**Cifrado de datos personales (SEC-013, D-S16).** Números de identificación, licencias
federales y teléfonos se guardan **cifrados** en la base de datos y en los respaldos; solo la
aplicación, con `ENCRYPTION_KEY`, puede leerlos. Consecuencias:
- La búsqueda por identificación o licencia es **exacta** (número completo; guiones, espacios
  y mayúsculas no importan). La búsqueda parcial es solo por nombre.
- En listas y catálogos el número aparece enmascarado (últimos 4); el detalle del registro
  muestra el valor completo solo a quien tiene permiso de verlo.
- Al **actualizar** una instalación anterior, `db:bootstrap` cifra los datos existentes
  automáticamente (también: `npm run db:encrypt-fields`, es seguro repetirlo). Los respaldos
  hechos **antes** de actualizar siguen en texto plano: elimínelos cuando ya no se necesiten.

## 9. Auditoría (`audit.view`)

Toda creación, cambio, baja, exportación, inicio/cierre de sesión e intento fallido queda con
usuario, fecha, IP, navegador y dispositivo. Cada entrada está **encadenada con hash** a la
anterior: **Verificar integridad** recorre la cadena y señala la primera entrada alterada.
Filtre por usuario, entidad, acción y fechas.

## 10. Analítica y reportes

- **Analítica** (`analytics.view`): filtros por sitio, caseta, fechas, turno, tipo; drill-down
  hasta el registro; exportación a Excel/PDF (`reports.export`).
- **Reportes programados** (`reports.schedule`): diario/semanal/mensual por correo en Excel o
  PDF. Corren con los permisos **actuales** de quien los creó; si lo pierde o se desactiva, el
  reporte queda en error hasta que otro usuario lo vuelva a crear.

## 11. Tabletas de caseta (PWA)

**Registro (obligatorio, SEC-005 / D-S15).** Los oficiales solo inician sesión desde tabletas
registradas. Para registrar una:
1. En la **propia tableta**, el supervisor (o responsable de seguridad / superadministrador,
   permiso `devices.manage`) inicia sesión con su segundo factor.
2. **Administración → Tabletas de caseta → Este equipo**: elija la caseta, escriba un nombre y
   toque **Registrar esta tableta**. La tableta genera una llave que no puede copiarse a otro
   equipo; al servidor solo viaja la parte pública.
3. Cierre sesión: los oficiales de ese sitio ya pueden entrar con su PIN o contraseña.

**Revocar** (extravío, robo, reemplazo): en la lista, **Revocar** con el motivo. Se cierran
sus sesiones, deja de poder sincronizar y se genera una alerta de seguridad. Borrar los datos
del navegador de la tableta también exige registrarla de nuevo.

**PIN de oficiales:** cada oficial lo define en *Mi perfil*. En *Usuarios → detalle*,
**Desbloquear** reactiva un PIN bloqueado por intentos y **Restablecer PIN** lo elimina.

**Revisión de registros sin conexión:** si un registro llega con más de 15 minutos de retraso
aparece una alerta de seguridad «Registro sin conexión con N min de retraso» en Auditoría.
Verifique con el oficial que hubo un corte real. Registros con hora fuera de un corte de
conexión registrado se rechazan automáticamente.

- Publique el sistema con **HTTPS** (obligatorio para cámara, lector QR y modo sin conexión).
- En la tableta abra el sistema en Chrome/Edge (Android) o Safari (iPad) → **Instalar
  aplicación** / **Agregar a pantalla de inicio**. Se abre directo en *Caseta*.
- Inicie sesión **con conexión** al menos una vez por turno para que la tableta guarde las
  pantallas de caseta.
- Cada oficial debe sincronizar sus pendientes **antes** de entregar la tableta (indicador sin
  pendientes). Los registros de otro usuario se ven en *Pendientes* pero solo él puede
  enviarlos.

## 12. Respaldos (SEC-018)

El servicio `backup` respalda la base **cada hora**, cifrada, y las evidencias a diario; si se
configuró, deja una copia en la nube que nadie puede borrar durante 35 días. Cada mes prueba
solo que el respaldo se pueda restaurar. En **Auditoría → Respaldos** se ve el último respaldo,
si tiene copia fuera del servidor y la última prueba; si algo falla llega una alerta de seguridad.

- La **llave maestra** para descifrar los respaldos no está en el servidor: la custodia el área
  de seguridad (bóveda y sobre sellado). Sin ella no se puede recuperar ante un desastre.
- Procedimiento de restauración y configuración del bucket: `security/RESPALDOS.md`.

## 13. Recuperación de contraseña y avisos de equipo nuevo (D-S23)
- En la pantalla de inicio, «¿Olvidaste tu contraseña?» envía un enlace al correo registrado
  del usuario. El enlace vale 15 minutos y una sola vez; al usarlo se cierran todas las
  sesiones de esa cuenta. Requiere SMTP configurado (`SMTP_HOST`).
- El segundo factor **no** se recupera por correo: si un usuario perdió su teléfono o llave,
  un administrador le restablece el 2FA desde Usuarios tras verificar su identidad en persona.
- Cuando alguien entra desde un equipo o navegador nuevo, el usuario recibe un aviso en la app y
  por correo. Si no fue él, debe cambiar su contraseña y avisar a seguridad; el evento queda en
  Auditoría como «inicio desde equipo nuevo».
- Reportes de vulnerabilidades: el contacto publicado en `/.well-known/security.txt` se define
  con `SCA_SECURITY_CONTACT`; la política está en `/divulgacion`.

## 14. Gafetes y QR firmados (D-S24)
- Catálogos → Empleados → (empleado) → **Gafete firmado** muestra el QR para imprimir. Pide
  confirmar tu identidad y queda en Auditoría.
- **Reemitir gafete** anula el anterior al instante: úsalo si se pierde, o si un empleado se
  va sin devolverlo. En caseta, el gafete anterior se rechaza y genera alerta de seguridad.
- Los gafetes impresos antes de este cambio siguen sirviendo hasta que actives
  `SCA_BADGE_REQUIRE_SIGNED=true`; planea la reimpresión y actívalo después.
- Los QR de cita ahora van firmados; las citas creadas antes siguen funcionando con su QR.

## 15. Patio pensión y Monitor de embarques (D-064)
Flujo completo en `docs/PATIO_PENSION.md`.
1. **Caseta del patio pensión:** dé de alta la caseta (Catálogos → Casetas) y sus oficiales. En **Administración →
   Módulos**, actívele `pension.entry` (llegadas; `pension.seals` es obligatorio con él), `pension.calls` (recibir
   llamadas y dar salida) y `pension.exit` (salida sin llamada). Registre su tableta como cualquier caseta.
2. **Embarques:** en el sitio active `dock_calls.view` (Monitor de embarques) y `dock_calls.request` (llamar, cambiar,
   cancelar). Cree los usuarios con el rol **Embarques** (`SHIPPING`): solo ve el monitor (unidades en pensión sin
   datos personales del chofer, unidades en planta y andenes); el segundo factor (TOTP) es obligatorio.
3. **Tiempos de alerta:** en Configuración (§6). Son globales; el supervisor del sitio recibe la alerta en *Alertas*.
4. La caseta de carga no requiere módulo nuevo: recibe las unidades «En camino» y compara los sellos de la pensión.
5. Las estancias del patio pensión conservan la retención de personas (§8): una persona con estancia reciente no se
   anonimiza.
