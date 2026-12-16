# Documentos legales — plantillas

> ⚠️ **BORRADORES PARA REVISIÓN DE ABOGADO.** Ninguno de estos documentos es asesoría legal ni debe
> firmarse o publicarse sin que un abogado mexicano especialista en protección de datos y
> contratos de tecnología los revise y ajuste. Están redactados con base en la **Ley Federal de
> Protección de Datos Personales en Posesión de los Particulares publicada en el DOF el 20 de marzo
> de 2025** (en adelante, LFPDPPP), que sustituyó a la de 2010; su reglamento y lineamientos pueden
> cambiar. Verificar con el abogado la autoridad garante vigente (con la reforma de 2025 las
> funciones del extinto INAI en materia de particulares pasaron a la Secretaría Anticorrupción y
> Buen Gobierno) y los plazos.

Los textos entre `[●]` deben llenarse. Denominación usada: **In-hse Solutions, S.A. de C.V.**
(producto **SCA System by Inhse Solutions**); si cambia la razón social, reemplazar en todos.

## Quién es quién (punto clave para los clientes que auditan)

| Rol en la LFPDPPP | Quién | Por qué |
|---|---|---|
| **Responsable** | El **cliente** (empresa dueña de las instalaciones) | Decide qué datos se piden en sus casetas y para qué |
| **Encargado** | **In-hse Solutions** | Trata los datos solo por cuenta e instrucciones del cliente, para prestar el servicio SCA |
| **Subencargados** | Proveedores de nube y servicios (ver `SUBPROCESADORES.md`) | Infraestructura sin acceso al contenido salvo lo técnico indispensable |
| **Titulares** | Visitantes, contratistas, proveedores, choferes, empleados del cliente | Personas registradas en caseta |

Por eso el **aviso de privacidad de la caseta es del cliente** (modelo en
`AVISO_PRIVACIDAD_CLIENTE_MODELO.md`), y el aviso de In-hse cubre solo los datos que In-hse trata como
responsable (sus clientes, prospectos, usuarios del sitio web y soporte).

| Documento | Para qué | Quién lo firma / publica |
|---|---|---|
| [AVISO_PRIVACIDAD_INTEGRAL.md](AVISO_PRIVACIDAD_INTEGRAL.md) | Aviso de In-hse como responsable | Publicar en `<dominio>/privacidad` |
| [AVISO_PRIVACIDAD_SIMPLIFICADO.md](AVISO_PRIVACIDAD_SIMPLIFICADO.md) | Versión corta de In-hse (formularios, correo) | Pie de formularios |
| [AVISO_PRIVACIDAD_CLIENTE_MODELO.md](AVISO_PRIVACIDAD_CLIENTE_MODELO.md) | Modelo integral + simplificado para la caseta del cliente | El cliente lo adapta y publica |
| [TERMINOS_Y_CONDICIONES.md](TERMINOS_Y_CONDICIONES.md) | Uso de la plataforma por los usuarios | Aceptación en el primer acceso |
| [CONTRATO_SAAS.md](CONTRATO_SAAS.md) | Contrato marco de servicios | In-hse y cliente |
| [SLA.md](SLA.md) | Niveles de servicio, severidades, créditos | Anexo del contrato |
| [DPA_ENCARGO_TRATAMIENTO.md](DPA_ENCARGO_TRATAMIENTO.md) | Cláusulas de encargo de tratamiento | Anexo del contrato |
| [SUBPROCESADORES.md](SUBPROCESADORES.md) | Lista pública de subencargados | Publicar y mantener |
| [RESUMEN_SEGURIDAD.md](RESUMEN_SEGURIDAD.md) | Resumen para cuestionarios de seguridad (Trust Center) | Entregar a clientes |
| [FACTURACION_Y_COBRO.md](FACTURACION_Y_COBRO.md) | CFDI 4.0, métodos de pago, cobranza | Uso interno |

## Para la revisión del abogado (lista de preguntas)
1. Confirmar autoridad garante, plazos de respuesta ARCO y obligaciones de notificación de
   vulneraciones vigentes con la LFPDPPP 2025 y su reglamento.
2. Validar la calificación In-hse = encargado / cliente = responsable para todos los esquemas
   (también el autoalojado en servidores del cliente, donde In-hse podría no tratar datos en absoluto).
3. Confirmar si el uso de Cloudflare (red global; los datos en tránsito pueden pasar por nodos fuera
   de México) constituye remisión internacional y cómo informarlo.
4. Límites de responsabilidad, penas y créditos razonables para el mercado mexicano.
5. Si conviene registrar la marca "SCA System" ante el IMPI antes del lanzamiento.
6. Requisitos del contrato de prestación de servicios con el integrador externo que opera la
   plataforma (será subencargado o personal de In-hse para efectos de confidencialidad).
