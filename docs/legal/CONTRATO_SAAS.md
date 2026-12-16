# Contrato de prestación de servicios de software (SaaS) — modelo

> ⚠️ BORRADOR PARA REVISIÓN DE ABOGADO. Estructura y cláusulas sugeridas; el abogado debe adecuar
> redacción, formalidades (poderes, testigos, firma electrónica avanzada o autógrafa) y anexos.

**CONTRATO** que celebran, por una parte, **In-hse Solutions, S.A. de C.V.** ("EL PROVEEDOR"),
representada por [●], y por la otra **[razón social]** ("EL CLIENTE"), representada por [●].

## Declaraciones
I. De EL PROVEEDOR: constitución (escritura [●]), RFC [●], domicilio [●], facultades del representante.
II. De EL CLIENTE: constitución, RFC, domicilio, facultades; que es **responsable** de los datos
personales que se registren en sus instalaciones.

## Cláusulas

**PRIMERA. Objeto.** EL PROVEEDOR otorga a EL CLIENTE el derecho no exclusivo e intransferible de
usar la plataforma SCA System ("el Servicio") para el control de accesos de los sitios listados en
el **Anexo A (Alcance y precios)**, durante la vigencia.

**SEGUNDA. Modalidad de alojamiento** (marcar una):
- [ ] **Nube In-hse:** el Servicio se aloja en infraestructura contratada por EL PROVEEDOR (Amazon
  Web Services, región México), en un entorno aislado exclusivo para EL CLIENTE (base de datos,
  llaves de cifrado y almacenamiento propios).
- [ ] **Infraestructura de EL CLIENTE:** el Servicio se instala en servidores o nube de EL CLIENTE
  (p. ej., su suscripción de Microsoft Azure). EL CLIENTE provee y paga la infraestructura y es
  responsable de su seguridad física y de red; EL PROVEEDOR instala, actualiza y da soporte con el
  acceso que EL CLIENTE autorice. El SLA aplica solo a lo que EL PROVEEDOR controla.
- [ ] **Híbrida:** [describir].

**TERCERA. Precio y pago.** Según Anexo A: cuota de implementación única y cuota mensual por
[sitio / caseta / usuario], más IVA. Facturación mensual anticipada con CFDI 4.0; pago a [●] días
naturales. Mora: [●] % mensual. Ajuste anual conforme al INPC o al tipo de cambio [definir].
Falta de pago de más de [30] días permite suspender el Servicio previo aviso de [10] días hábiles.

**CUARTA. Vigencia.** [12] meses forzosos desde la fecha de arranque, con renovación automática
por periodos iguales salvo aviso con [60] días de anticipación.

**QUINTA. Niveles de servicio.** Conforme al **Anexo B (SLA)**. Los créditos del SLA son la
compensación única por indisponibilidad, salvo dolo o negligencia grave.

**SEXTA. Obligaciones de EL PROVEEDOR.** Operar, mantener, respaldar y actualizar el Servicio;
aplicar las medidas del **Anexo D (Resumen de seguridad)**; soporte en los horarios del SLA;
avisar con [5] días hábiles los mantenimientos programados; entregar evidencias razonables de
seguridad para auditorías de EL CLIENTE (ver cláusula novena).

**SÉPTIMA. Obligaciones de EL CLIENTE.** Designar administradores; gestionar altas y bajas de sus
usuarios; proveer conectividad y equipo en caseta (salvo que se contrate); publicar su aviso de
privacidad y obtener los consentimientos aplicables; usar el Servicio conforme a la ley.

**OCTAVA. Datos personales.** EL PROVEEDOR actúa como **encargado** y trata los datos solo conforme
a las instrucciones de EL CLIENTE y al **Anexo C (Encargo de tratamiento / DPA)**, que forma parte
integral de este contrato.

**NOVENA. Auditoría.** EL CLIENTE podrá, una vez al año y con [15] días hábiles de aviso, solicitar
cuestionarios, evidencias, reportes de pruebas de penetración (resumen) o realizar una auditoría
con un tercero sujeto a confidencialidad, sin acceso a datos de otros clientes ni afectación del
servicio. Auditorías adicionales por incidente confirmado sin costo; las demás a costo de EL CLIENTE.

**DÉCIMA. Propiedad de la información.** La información capturada pertenece a EL CLIENTE. EL
PROVEEDOR no la usará para fines propios ni la compartirá, salvo requerimiento de autoridad
(previo aviso a EL CLIENTE cuando la ley lo permita).

**DÉCIMA PRIMERA. Propiedad intelectual.** El software, sus mejoras, documentación y marcas son
de EL PROVEEDOR. No se transfiere código fuente. [Opcional: depósito de código en escrow.]

**DÉCIMA SEGUNDA. Confidencialidad.** Durante la vigencia y [5] años después; los datos
personales y secretos de seguridad, de forma indefinida.

**DÉCIMA TERCERA. Responsabilidad.** La responsabilidad total de cada parte se limita al monto
pagado por EL CLIENTE en los [12] meses previos al hecho, salvo: dolo, negligencia grave,
incumplimiento de confidencialidad o de protección de datos [definir tope distinto], y
obligaciones de pago. Ninguna parte responde por daños indirectos o lucro cesante. SCA es una
herramienta de apoyo; la seguridad física de las instalaciones sigue siendo de EL CLIENTE.

**DÉCIMA CUARTA. Seguros.** EL PROVEEDOR mantendrá [seguro de responsabilidad civil profesional
y ciberriesgos por $[●] MXN] — recomendado para clientes corporativos.

**DÉCIMA QUINTA. Terminación.** Por incumplimiento no subsanado en [30] días; por concurso
mercantil; anticipada por EL CLIENTE con pago de [●].

**DÉCIMA SEXTA. Salida y devolución de datos.** Al terminar, EL PROVEEDOR: (a) mantendrá acceso de
solo lectura [30] días; (b) entregará una exportación completa (base de datos en formato estándar
y evidencias) en [15] días hábiles a solicitud; (c) eliminará los datos de producción en [30] días
y entregará constancia; los respaldos inmutables se eliminan solos al vencer su plazo (máximo 35 días).

**DÉCIMA SÉPTIMA. Subcontratación.** EL PROVEEDOR puede apoyarse en terceros (operador
integrador, proveedores de nube) que se obligan a confidencialidad y seguridad equivalentes;
responde por ellos frente a EL CLIENTE.

**DÉCIMA OCTAVA. Caso fortuito.** Incluye fallas generalizadas de internet o del proveedor de nube
ajenas a EL PROVEEDOR, sin perjuicio del plan de recuperación.

**DÉCIMA NOVENA. Avisos.** Por escrito a los domicilios y correos del Anexo A.

**VIGÉSIMA. Ley y jurisdicción.** Leyes federales de México; tribunales de [●], renunciando a otro fuero.

**Anexos:** A. Alcance, sitios, precios y contactos · B. SLA (`SLA.md`) · C. Encargo de
tratamiento (`DPA_ENCARGO_TRATAMIENTO.md`) y subencargados (`SUBPROCESADORES.md`) · D. Resumen de
seguridad (`RESUMEN_SEGURIDAD.md`).
