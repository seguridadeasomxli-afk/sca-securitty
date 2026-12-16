# Subencargados (subprocesadores) — SCA System by Inhse Solutions

> ⚠️ BORRADOR PARA REVISIÓN DE ABOGADO. Publicar en `[dominio]/subprocesadores` y mantener al día.
> Avisar a los clientes con 30 días de anticipación antes de agregar o cambiar uno (DPA cláusula 6).
> Última actualización: [●].

| Proveedor | Servicio | Datos personales de los clientes que trata | Ubicación | Aplica en |
|---|---|---|---|---|
| **Amazon Web Services México, S. de R.L. de C.V.** / Amazon Web Services, Inc. | Cómputo, base de datos, almacenamiento de evidencias, respaldos, correo transaccional (SES), llaves de cifrado | Todos los datos de la plataforma, **cifrados**; AWS no accede al contenido | México (región mx-central-1, Querétaro) | Nube In-hse |
| **Cloudflare, Inc.** | DNS, protección contra ataques (WAF, DDoS), TLS en el borde | Tráfico web en tránsito (incluye lo que se captura en pantalla); no almacena el contenido | Red global (nodos en México y otros países) | Nube In-hse y opcional en autoalojado |
| **[Integrador / operador externo]** | Operación, monitoreo, soporte de 2.º nivel | Acceso administrativo restringido y registrado, solo cuando se requiere | México | Todas |
| **Microsoft Corporation** (Microsoft 365) | Correo y comunicaciones de soporte | Lo que el cliente envíe en tickets/correos | [Verificar región del tenant: EE. UU./México] | Todas |
| **Better Stack, s.r.o.** | Monitoreo de disponibilidad y página de estado | Ninguno (solo revisa la página de salud) | UE/EE. UU. | Nube In-hse |
| **[Mesa de ayuda]** | Tickets de soporte | Lo que el cliente escriba en tickets | [●] | Todas |

**Proveedores sin acceso a datos personales de los clientes:** GitHub (código y construcción de
imágenes), 1Password (credenciales administrativas), Tailscale (VPN administrativa). [Sentry,
cuando se integre, se agregará con la configuración de envío de datos personales desactivada.]
