# Facturación y cobro (uso interno)

> ⚠️ Revisar con el contador y el abogado. Información fiscal general vigente a diciembre de 2026;
> verificar cambios en el SAT antes de operar.

## CFDI 4.0
- Emitir **CFDI de ingreso** por cada cuota (implementación y mensualidad). Datos del receptor
  obligatorios: RFC, nombre o razón social **exactamente** como en su constancia de situación
  fiscal, régimen fiscal, código postal del domicilio fiscal y uso de CFDI (normalmente **G03
  Gastos en general**).
- Clave de producto/servicio sugerida: **81112100 Servicios de internet** o **81111500 Ingeniería
  de software o hardware** / **43232300 Software de consultas y gestión de datos** — validar con el
  contador la más adecuada para SaaS. Unidad: **E48 Unidad de servicio**.
- IVA 16 %. Entre personas morales normalmente **no** hay retenciones de ISR ni IVA por este
  servicio — confirmar con el contador.
- Método de pago: **PUE** si se cobra antes o al emitir; **PPD** si se cobra después (entonces
  emitir **complemento de recepción de pagos** — REP — a más tardar el día 5 del mes siguiente al pago).
- Moneda: facturar en **MXN** de preferencia (los costos de nube están en USD; considerar ajuste
  por tipo de cambio en el contrato). Si se factura en USD, indicar tipo de cambio FIX del día.
- Créditos del SLA → **CFDI de egreso** (nota de crédito) relacionado con la factura original.
- Cancelaciones: con motivo SAT y aceptación del receptor cuando aplique.

## Proveedor de facturación (PAC)
Contratar un PAC o sistema de facturación con API (p. ej., Facturama, Facturapi, Bind ERP,
Contpaqi — comparar costo por timbre). Guardar el certificado de sello digital (CSD) **solo** en el
sistema de facturación y su contraseña en 1Password › Administración. La e.firma (FIEL) del
representante **nunca** se carga a sistemas de terceros.

## Cobro
| Medio | Uso recomendado | Notas |
|---|---|---|
| **Transferencia SPEI** | Clientes corporativos (lo más común) | Referencia por factura; conciliación con el estado de cuenta |
| Domiciliación / cargo recurrente con tarjeta (Stripe México, Conekta, Openpay, Mercado Pago) | Clientes pequeños | Comisión aprox. 3–4 % + IVA (estimado; verificar); nunca guardar datos de tarjeta en SCA |
| Portal de proveedores del cliente | Corporativos | Alta como proveedor: constancia fiscal, opinión de cumplimiento SAT (32-D), comprobante de domicilio, carátula bancaria, acta y poder, REPSE si aplica (no aplica a SaaS, confirmar) |

## Calendario
- Día 1: factura mensual anticipada (PUE si se espera pago inmediato; PPD si el cliente paga a 30 días).
- Día 15 y 25: recordatorios de pago.
- Más de 30 días: aviso formal de suspensión (10 días hábiles, cláusula tercera del contrato).
- Mensual: conciliación AWS (factura en USD de Amazon Web Services México, con CFDI) contra ingresos;
  revisar `docs/despliegue/COSTOS.md`.
