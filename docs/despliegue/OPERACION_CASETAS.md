# Operación en sitio — casetas

> Para el responsable de seguridad física y el técnico instalador. Precios de equipo *(est.)*:
> confírmalos con el proveedor. Manual del oficial: `docs/MANUAL_CASETA.md`.

## 1. Conectividad

| Elemento | Mínimo | Recomendado |
|---|---|---|
| Enlace principal | Fibra o cable, 10 Mbps bajada / 5 Mbps subida por caseta | 20/10 Mbps dedicado a seguridad (VLAN propia) |
| Respaldo | Módem/router LTE o 5G con SIM de otro operador que el enlace principal | Router con conmutación automática (*failover*) y SIM de datos empresarial |
| Latencia a AWS México | < 80 ms | < 40 ms |
| Consumo estimado | ~1–3 GB/mes por tableta (fotos de identificación y monitor) | Plan LTE de 10 GB por caseta |

El SCA sigue registrando **personas sin conexión** (cola cifrada en la tableta) y sincroniza al
volver; vehículos, carga y sellos requieren conexión. El cambio a LTE debe ser automático y en
segundos: pruébalo desconectando el cable principal.

Puertos de salida necesarios: **solo HTTPS (443) y HTTP/3 (UDP 443)** hacia `<cliente>.<dominio>`.
Si el cliente filtra por dominio, autoriza `*.<dominio>` (y `challenges.cloudflare.com`).

## 2. Equipo por caseta

| Equipo | Especificación | Costo aprox. *(est.)* |
|---|---|---|
| Tableta | 10–11", Android 13+ con Android Enterprise o iPad (9ª gen o superior); cámara trasera ≥ 8 MP con autoenfoque; 4 GB RAM; 64 GB | 250–450 USD |
| Soporte | Base de escritorio o brazo de pared con candado, giratoria (para fotografiar identificaciones), carcasa resistente | 60–150 USD |
| Lector QR / código de barras | Opcional (la cámara ya lee QR); lector USB/Bluetooth 2D para filas largas | 50–120 USD |
| Impresora de gafetes | Opcional: térmica de etiquetas o tarjetas (Zebra/Brother) con conectividad de red | 200–1,500 USD |
| UPS | 600–1,000 VA, ≥ 30 min para router + tableta + lector | 80–150 USD |
| Iluminación | Lámpara LED para foto de identificación de noche | 20–40 USD |

## 3. Administración de tabletas (MDM) — Microsoft Intune

**[ACCIÓN HUMANA]** (el cliente puede usar su propio MDM; si no, se usa el Intune de In-hse):
1. Intune → *Devices → Enrollment → Android → Corporate-owned dedicated devices* → perfil
   "SCA Caseta" → token de inscripción (QR).
2. *Configuration profiles → Android Enterprise → Dedicated devices → Kiosk mode: Single app* →
   app **Microsoft Edge** o **Chrome administrado** con página de inicio `https://<cliente>.<dominio>/caseta`.
3. Restricciones: sin instalar apps, sin depuración USB, sin capturas de pantalla fuera de la app,
   pantalla de bloqueo con PIN del dispositivo, cifrado obligatorio, actualizaciones del sistema
   automáticas en ventana nocturna.
4. Permisos de la app: cámara permitida para el dominio del SCA.
5. Cumplimiento: tableta sin parches de seguridad de > 90 días → no conforme (aviso a TI).
6. Acciones remotas disponibles: **bloquear, borrar (wipe), localizar** (ver `runbooks/04`).

En iPad: Apple Business Manager + Intune, *Single App Mode* con Safari/Edge.

## 4. Lista de instalación por caseta

Caseta: ____________ · Sitio: ____________ · Fecha: ____/____/____ · Técnico: ____________

- [ ] Enlace principal probado (velocidad: ____ / ____ Mbps, latencia ____ ms)
- [ ] LTE/5G instalado y **failover probado** desconectando el enlace principal
- [ ] UPS conectada (router, tableta, lector); prueba de 5 minutos sin corriente
- [ ] Tableta inscrita en MDM en modo kiosco (número de serie: ____________)
- [ ] Hora automática activada (la tableta valida la hora; D-S15)
- [ ] Soporte fijo con candado; cámara apunta bien a identificaciones con la luz del lugar
- [ ] Supervisor **registró la tableta** en el SCA (Administración → Tabletas de caseta)
- [ ] Oficiales con usuario y PIN propio; prueba de entrada y salida de una persona
- [ ] Prueba sin conexión: modo avión → registrar entrada → quitar modo avión → se sincroniza
- [ ] Lector QR (si aplica) y prueba de cita con QR
- [ ] Impresora de gafetes (si aplica) y gafete firmado de prueba
- [ ] Aviso de privacidad **simplificado** visible en la caseta
- [ ] Teléfono de soporte y procedimiento de tableta robada a la vista del supervisor

Firma del técnico: ____________ · Firma del supervisor de seguridad: ____________
