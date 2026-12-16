# Anexo C — Cláusulas de encargo de tratamiento de datos personales (DPA)

> ⚠️ BORRADOR PARA REVISIÓN DE ABOGADO. Basado en las obligaciones del encargado previstas en la
> LFPDPPP (DOF 20/03/2025) y su reglamento; verificar artículos aplicables.

**Partes:** [razón social del cliente] ("RESPONSABLE") e In-hse Solutions, S.A. de C.V. ("ENCARGADO").

1. **Objeto y alcance.** El ENCARGADO trata datos personales por cuenta del RESPONSABLE
   únicamente para prestar el servicio SCA System descrito en el Contrato.
   - **Titulares:** visitantes, contratistas, proveedores, choferes, empleados y usuarios del RESPONSABLE.
   - **Datos:** identificación (nombre, tipo y número de identificación), contacto, imagen
     (fotografía de la persona y de su identificación), firma, placas y datos de vehículos y
     carga, licencia federal de conductor, horarios de entrada y salida, datos técnicos de los
     usuarios. **No** datos sensibles ni biométricos.
   - **Operaciones:** almacenamiento, consulta, cifrado, respaldo, anonimización y eliminación;
     soporte técnico.
   - **Duración:** la del Contrato, más el periodo de salida de la cláusula 11.
2. **Instrucciones.** El ENCARGADO trata los datos solo conforme a las instrucciones documentadas
   del RESPONSABLE (el Contrato, este anexo y la configuración que el RESPONSABLE realiza en la
   plataforma, como plazos de retención). Avisará si considera que una instrucción es ilegal.
3. **Finalidad limitada.** No usará los datos para fines propios, comerciales, de perfilamiento o
   de entrenamiento de modelos, ni los combinará con otros clientes.
4. **Confidencialidad.** Todo el personal y terceros con acceso están obligados por escrito a
   confidencialidad, reciben capacitación y tienen acceso de mínimo privilegio con segundo factor.
5. **Seguridad.** Medidas del **Anexo D** (`RESUMEN_SEGURIDAD.md`), que incluyen como mínimo:
   cifrado TLS 1.2+ en tránsito y en reposo (llaves por cliente); cifrado adicional de número de
   identificación, licencia y teléfonos; aislamiento por cliente (base de datos, llaves y
   almacenamiento propios) y por sitio (seguridad a nivel de fila); bitácora inmutable; respaldos
   cifrados inmutables; gestión de vulnerabilidades; pruebas de penetración anuales.
6. **Subencargados.** El RESPONSABLE autoriza de forma general a los subencargados de
   `SUBPROCESADORES.md`. El ENCARGADO avisará con **30 días** de anticipación cualquier alta o
   cambio; el RESPONSABLE podrá oponerse por motivos razonables y, si no hay alternativa, terminar
   el servicio afectado sin penalización. El ENCARGADO impone obligaciones equivalentes y responde
   por ellos.
7. **Ubicación y transferencias.** Los datos en reposo se alojan en México (AWS región México
   Central). El tráfico web pasa por la red de Cloudflare, que puede procesar datos en tránsito en
   nodos fuera de México para protección contra ataques [informar como remisión internacional si
   el abogado así lo determina]. Cualquier otro cambio de ubicación requiere aviso previo.
8. **Derechos ARCO.** La plataforma permite al RESPONSABLE buscar, exportar y anonimizar los datos
   de un titular. Si el ENCARGADO recibe una solicitud directamente, la turnará al RESPONSABLE en
   **3 días hábiles** sin responderla, y le dará apoyo razonable.
9. **Vulneraciones de seguridad.** El ENCARGADO avisará al RESPONSABLE **sin dilación y a más tardar
   en 24 horas** desde que confirme una vulneración que afecte los datos, con la información de
   `docs/despliegue/runbooks/08_brecha_datos_personales.md`, y colaborará con la notificación a
   titulares y autoridades que corresponda al RESPONSABLE.
10. **Auditoría.** Conforme a la cláusula novena del Contrato; el ENCARGADO pondrá a disposición la
    información necesaria para demostrar el cumplimiento de este anexo.
11. **Devolución y supresión.** Al terminar: exportación completa a solicitud en 15 días hábiles;
    supresión de los datos de producción en 30 días con constancia; los respaldos inmutables se
    eliminan automáticamente al cumplir su plazo (máximo 35 días) y no se usan entretanto salvo
    para restaurar a petición del RESPONSABLE.
12. **Esquema autoalojado.** Si el servicio se instala en infraestructura del RESPONSABLE, el
    ENCARGADO solo accede a los datos durante soporte autorizado, con acceso registrado, y no
    conserva copias.
13. **Responsabilidad.** Conforme al Contrato; el ENCARGADO responde si trata los datos en
    contravención de las instrucciones o de este anexo.
