# Verificación de contenedores de producción (SEC-017)

Fecha: 2026-12-16T05:49:22Z · Imagen: `sca-app:local` (sha256:9557d01b5178)

| Contenedor | Control | Resultado |
|---|---|---|
| app | Estado de salud healthy | OK |
| app | Usuario no root (65532) | OK |
| app | Proceso corre con UID 65532 | OK |
| app | Sin shell en la imagen | OK |
| app | Sin npm en la imagen | OK |
| app | Sistema de archivos raíz de solo lectura | OK |
| app | El código es de root: la app no puede modificarlo | OK |
| app | Evidencias escribibles (volumen) | OK |
| postgres | Solo lectura (read_only) | OK |
| postgres | cap_drop ALL | OK |
| postgres | no-new-privileges | OK |
| postgres | Límite de procesos | OK |
| postgres | Bitácora rotada | OK |
| redis | Solo lectura (read_only) | OK |
| redis | cap_drop ALL | OK |
| redis | no-new-privileges | OK |
| redis | Límite de procesos | OK |
| redis | Bitácora rotada | OK |
| app | Solo lectura (read_only) | OK |
| app | cap_drop ALL | OK |
| app | no-new-privileges | OK |
| app | Límite de procesos | OK |
| app | Bitácora rotada | OK |
| proxy | Solo lectura (read_only) | OK |
| proxy | cap_drop ALL | OK |
| proxy | no-new-privileges | OK |
| proxy | Límite de procesos | OK |
| proxy | Bitácora rotada | OK |
| backup | Solo lectura (read_only) | OK |
| backup | cap_drop ALL | OK |
| backup | no-new-privileges | OK |
| backup | Límite de procesos | OK |
| backup | Bitácora rotada | OK |
| postgres | Imagen fijada por digest | OK |
| redis | Imagen fijada por digest | OK |
| proxy | Imagen fijada por digest | OK |
| backup | Imagen fijada por digest | OK |
| postgres | Sin puertos publicados | OK |
| redis | Sin puertos publicados | OK |
| app | Sin puertos publicados | OK |
| redis | Exige contraseña | OK |
| proxy | HTTPS responde /api/health | OK |
| proxy | HTTP redirige a HTTPS | OK |
| proxy | HSTS presente | OK |
| data | Red de datos sin salida a internet | OK |
| app | Migraciones aplicadas al arrancar | OK |
| app | La app se conecta como sca_app (mínimo privilegio) | OK |
| proxy | Inicio de sesión responde 200 con CSP | OK |
| app | Arrancó sin errores de configuración | OK |

**Resultado: todos los controles pasan.**
