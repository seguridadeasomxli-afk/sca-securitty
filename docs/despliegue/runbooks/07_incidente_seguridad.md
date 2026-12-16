# 07 · Incidente de seguridad

Complementa el plan formal `security/docs/RESPUESTA_INCIDENTES.md` (roles, clasificación,
conservación de evidencia). **Quién:** guardia + responsable de seguridad + dirección.

## Disparadores
Alertas de la app (cadena de bitácora rota, fuerza bruta, cambio de privilegios, exportación
masiva, dispositivo revocado), GuardDuty/Security Hub, reporte en `seguridad@` (security.txt),
aviso del cliente, comportamiento anómalo en CloudTrail.

## Pasos
1. **Registrar** (hora UTC, quién reporta, qué se vio) en el ticket del incidente. No borres nada.
2. **Clasificar:** ¿afecta datos personales? → además, `08_brecha_datos_personales.md`.
3. **Contener** (minutos):
   - Cuenta de usuario comprometida → en la app: desactivar usuario (revoca sus sesiones) y
     restablecer factores; revisar su actividad en Auditoría.
   - Credencial de nube comprometida → IAM Identity Center: desactivar usuario; revocar sesiones
     activas del rol (*Revoke active sessions*); rotar secretos expuestos (`03`).
   - Ataque desde IPs → Cloudflare → *Security → WAF → Custom rules*: bloquear IP/ASN/país; activar
     *Under Attack Mode* si es volumétrico.
   - Tableta → `04_tableta_robada.md`.
   - Servidor comprometido (económica/cliente) → aislar en el firewall de la nube (solo VPN), tomar
     instantánea del disco **antes** de cualquier cambio, levantar uno nuevo con Ansible y restaurar (`02`).
4. **Preservar evidencia:** exportación firmada de la bitácora (`node scripts/verificar-bitacora.mjs`),
   CloudTrail, logs de ALB (S3), logs de Cloudflare, instantáneas. Hash SHA-256 de cada archivo.
5. **Erradicar y recuperar:** corregir la causa (parche, regla, configuración), desplegar, verificar.
6. **Comunicar** al cliente según contrato (aviso inicial ≤ 24 h para incidentes confirmados que
   le afecten; ver DPA).
7. **Lecciones:** informe en 10 días hábiles; si fue una vulnerabilidad, hallazgo SEC-xxx en
   `security/REPORTE_HALLAZGOS.md` con prueba de regresión.
