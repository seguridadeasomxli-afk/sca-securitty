# Resumen ejecutivo — Puesta en producción de SCA System by Inhse Solutions

> Para dirección, ventas y operación. Fecha de consulta de precios y servicios: 16/12/2026.
> Razón social provisional: **In-hse Solutions S.A. de C.V.** (si cambia, actualizar contratos,
> avisos de privacidad, cuentas y `INVENTARIO_SERVICIOS.md`).

## Qué vamos a hacer

Publicar el SCA como servicio profesional para clientes corporativos que auditan
ciberseguridad, con datos **alojados en México**, tres ambientes separados (desarrollo, pruebas
y producción), despliegues automáticos con aprobación, respaldos que nadie puede borrar y
documentación lista para entregar al área de seguridad del cliente.

## La recomendación en una tabla

| | Opción principal (recomendada) | Opción económica | En servidores del cliente |
|---|---|---|---|
| Dónde | AWS México (Querétaro), servicios administrados | Un servidor por cliente en AWS México | Nube o centro de datos del cliente (Azure, VMware…) |
| Disponibilidad | Alta (2 zonas, BD con réplica automática) | Un servidor | La del cliente |
| SLA que se puede ofrecer | **99.9 %** | 99.5 % | Según su infraestructura |
| Costo mensual con 1 cliente | ~520 USD (~12,000 MXN con IVA) | ~258 USD (~6,000 MXN con IVA) | Lo paga el cliente + nuestro soporte |
| Costo mensual con 5 clientes | ~933 USD (~187 USD por cliente) | ~597 USD (~119 USD por cliente) | — |
| Ideal para | Clientes con auditoría exigente o SLA 99.9 % | Pilotos y clientes pequeños | Clientes cuya política exige sus servidores |

Detalle, fuentes y proyección a 20 clientes: `COSTOS.md`. Arquitectura y diagramas: `ARQUITECTURA.md`.

**Por qué AWS y no Azure como principal:** se intentó primero Azure (los clientes usan Microsoft),
pero no se pudo confirmar en esta consulta la disponibilidad de su servicio de contenedores en la
región México ni verificar sus precios. AWS México sí, y la app ya funciona con sus servicios sin
cambios. **La experiencia Microsoft no se pierde:** los usuarios entran con su cuenta corporativa
de Microsoft (Entra ID) sin importar dónde esté alojado el sistema, y un cliente que exija Azure
se atiende con el modelo "en servidores del cliente".

**Dominio:** se recomienda **Cloudflare Registrar** para el `.com` (precio de costo, bloqueo de
transferencia, DNSSEC en un clic) y **Akky (NIC México)** para `.mx` / `.com.mx`. Hostinger sirve,
pero mezcla hospedaje y dominio y su DNS no tiene WAF; si se compra ahí, se delega el DNS a
Cloudflare de todos modos (guía, etapa 2).

## Cronograma (8 etapas, ~8 a 10 semanas)

| Etapa | Qué incluye | Duración estimada | Responsable principal |
|---|---|---|---|
| 1. Cuentas y fundamentos | Correos genéricos, gestor de contraseñas, llaves FIDO2, cuentas AWS/Cloudflare/GitHub a nombre de la empresa, alertas de gasto | 1 semana | Dirección + integrador |
| 2. Dominio, DNS y correo | Compra de dominio, Cloudflare, DNSSEC, correo corporativo, SPF/DKIM/DMARC | 3–5 días (DNS tarda hasta 48 h) | Integrador |
| 3. Infraestructura | Terraform de staging y producción, bóveda de respaldos | 1 semana | Integrador |
| 4. CI/CD y primer despliegue a staging | GitHub, ramas protegidas, despliegue automático | 3–5 días | Integrador |
| 5. Pruebas | Pentest externo, carga (1 000 usuarios), restauración, reversión | 2–3 semanas (el pentest manda) | Integrador + proveedor de pentest |
| 6. Piloto en caseta real | Una caseta de un cliente piloto, 2–4 semanas de operación | 2–4 semanas | Operación + cliente |
| 7. Producción y go-live | Checklist de salida, contratos firmados, alta del cliente | 1 semana | Todos |
| 8. Operación continua | Mantenimiento mensual, renovaciones, pruebas de restauración | Permanente | Integrador |

## Lo que falta antes del go-live (no técnico)

1. **Revisión legal** de los documentos de `docs/legal/` (avisos de privacidad, contrato, SLA,
   encargo de tratamiento) por un abogado en protección de datos — **obligatorio**.
2. **Pentest externo** por un tercero, con hallazgos críticos y altos cerrados.
3. **Registro de marca** "SCA System" ante el IMPI (clases 9 y 42 sugeridas) — recomendado.
4. **Piloto** en una caseta real con el cliente.
5. Definir **quién está de guardia** (integrador) y la matriz de escalamiento (`runbooks/06`).

## Riesgos principales y cómo se cubren

| Riesgo | Mitigación |
|---|---|
| Caída de un servidor o zona | Opción principal: 2 zonas y BD con réplica; económica: instantáneas diarias y respaldos cada hora |
| Ransomware o borrado malicioso | Respaldos cifrados en otra cuenta con bloqueo de 35 días (ni nosotros podemos borrarlos) |
| Robo de tableta | MDM con borrado remoto + revocación inmediata en el SCA (`runbooks/04`) |
| Fuga de datos personales | Cifrado de campos, aislamiento por cliente, bitácora inmutable, procedimiento de brecha (`runbooks/08`) |
| Dependencia de una persona | Cuentas de empresa con 2+ administradores, gestor de contraseñas corporativo, runbooks |
| Pérdida de la llave de cifrado | `ENCRYPTION_KEY` y la llave maestra de respaldos guardadas en dos lugares (bóveda + sobre sellado) |
