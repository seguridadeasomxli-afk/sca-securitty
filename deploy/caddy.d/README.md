# Ajustes de Caddy por instalación

`deploy/Caddyfile` importa `/etc/caddy/sitio.d/*.caddy`. Aquí no se versiona ningún `.caddy`:
cada instalación pone los suyos en `SCA_CADDY_SITIO_DIR` (Ansible usa `/etc/sca/caddy.d`).

Ejemplo (opción económica detrás de Cloudflare con certificado de origen, ver
`docs/despliegue/01_GUIA_PASO_A_PASO.md`, etapa 3):

```
tls /etc/caddy/sitio.d/origen.pem /etc/caddy/sitio.d/origen.key
```

La llave privada del certificado vive solo en el servidor (permisos 0600), nunca en el repo.
