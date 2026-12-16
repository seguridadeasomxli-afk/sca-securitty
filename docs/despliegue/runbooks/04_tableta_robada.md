# 04 · Tableta robada o extraviada

**Quién:** supervisor del sitio (pasos 1–2, en minutos) + integrador/TI (pasos 3–5).
**Meta:** sesión inutilizada en < 5 minutos desde el aviso.

1. **[ACCIÓN HUMANA — supervisor]** En el SCA: *Administración → Tabletas de caseta* → la tableta →
   **Revocar** → motivo "robo" o "extravío". Efecto inmediato: la tableta ya no puede iniciar sesión
   ni sincronizar; su sesión se invalida en el servidor y se genera una alerta de seguridad.
2. **[ACCIÓN HUMANA — supervisor]** Cambia el PIN de los oficiales que usaban esa tableta (o pide
   que lo hagan en *Mi perfil y seguridad → PIN de caseta*).
3. **[ACCIÓN HUMANA — TI]** Intune → *Devices* → número de serie → **Lock**, luego **Wipe**
   (borrado de fábrica). Si se recupera después, se vuelve a inscribir como nueva.
4. **[ACCIÓN HUMANA — integrador]** Revisa en *Administración → Auditoría* la actividad de la
   tableta desde la última vez que se vio; si hubo registros fuera de horario, abre incidente
   (`07_incidente_seguridad.md`).
5. **Datos en la tableta:** la cola sin conexión está cifrada y solo contiene registros pendientes;
   los que no se sincronizaron se pierden (se capturan de nuevo en otra tableta).

**[VERIFICACIÓN]** La tableta aparece como revocada; un intento de inicio desde ella falla; la
alerta "dispositivo revocado" aparece en Alertas; Intune muestra el borrado ejecutado.
