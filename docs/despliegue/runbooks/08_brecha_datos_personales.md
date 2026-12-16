# 08 · Vulneración (brecha) de datos personales

> **Revisar con el abogado.** Marco: Ley Federal de Protección de Datos Personales en Posesión de los
> Particulares (nueva ley publicada en el DOF el 20 de marzo de 2025) y su reglamento. Verificar con
> el abogado la autoridad competente vigente y los plazos aplicables al momento del incidente.

**Roles:** el **cliente es el responsable** del tratamiento (decide qué datos y para qué); **In-hse
Solutions es encargado** (los trata por cuenta del cliente). La notificación a los titulares le
corresponde al responsable; nosotros debemos avisarle **sin demora** y apoyarlo (DPA, cláusula de
vulneraciones).

## Pasos
1. **Confirmar** que hubo acceso, pérdida, alteración, destrucción o divulgación no autorizada de
   datos personales (no solo un intento bloqueado). Seguir `07` para contener.
2. **Avisar al cliente** (contacto de privacidad del contrato) en un plazo máximo de **24 horas**
   desde la confirmación (compromiso contractual sugerido), con lo que se sepa:
   - naturaleza del incidente y fecha/hora estimadas;
   - datos personales comprometidos (categorías: identificación, fotografías, placas, teléfonos —
     recordar que identificación, licencia y teléfonos van cifrados en la base, D-S16);
   - número aproximado de titulares y sitios;
   - medidas de contención tomadas y recomendadas;
   - contacto de In-hse para seguimiento.
3. **Apoyar al responsable** en la notificación a los titulares afectados (la ley exige informar
   sin dilación las vulneraciones que afecten de forma significativa sus derechos patrimoniales o
   morales): borrador de comunicado, preguntas frecuentes, recomendaciones.
4. **Registro de la vulneración** (bitácora interna, se conserva): descripción, fecha, motivo,
   acciones correctivas inmediatas y definitivas.
5. **Análisis de causa** y medidas para que no se repita; actualizar `security/docs/PIA.md` y la
   matriz de riesgos.

## Plantilla de aviso al cliente
> Asunto: Aviso de vulneración de seguridad — SCA — [Cliente] — [fecha]
> En cumplimiento del contrato de encargo de tratamiento, le informamos que el [fecha/hora UTC]
> identificamos [descripción breve]. Datos involucrados: [categorías]. Titulares estimados: [n].
> Medidas tomadas: [contención]. Recomendamos: [acciones]. Seguimiento: [nombre, teléfono, correo].
> Enviaremos el informe completo a más tardar el [fecha].
