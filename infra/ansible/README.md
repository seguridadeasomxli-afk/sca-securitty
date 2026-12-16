# Ansible — servidor único (opción económica o servidores del cliente)

Instala y endurece SCA en **un servidor Ubuntu 24.04** (VM de AWS creada con
`infra/terraform/modules/vm-cliente`, VM de Azure/VMware del cliente o servidor físico) con el
compose de producción (`docker-compose.prod.yml`).

| Rol | Qué hace |
|---|---|
| `base` | Paquetes, zona horaria UTC, NTP (chrony), usuario administrador `sca-admin` con llaves |
| `endurecimiento` | SSH solo con llave (sin root, AllowUsers), sysctl, UFW, fail2ban, actualizaciones automáticas, auditd |
| `docker` | Docker del repositorio oficial con `daemon.json` endurecido |
| `vpn` | Tailscale o WireGuard para administración |
| `sca` | Archivos del compose, `.env` desde el vault, certificado de origen, respaldo **antes** de actualizar, `up --wait`, verificación de salud |
| `auditoria` | Lynis; trae el informe a `evidencias/` |

## Requisitos
- En tu equipo (Linux, macOS o WSL en Windows): `pipx install ansible-core` y
  `ansible-galaxy collection install community.general ansible.posix community.docker`.
- Servidor con Ubuntu 24.04, 2 vCPU, 8 GB RAM, 100 GB SSD **cifrado**, creado con
  `cloud-init.yaml` (o, como mínimo, con tu llave SSH).
- **Firewall de la nube o perimetral**: abre 443 solo a las IP de Cloudflare (o a la red del
  cliente) y SSH solo a la VPN/IP del integrador. **Importante:** Docker publica puertos por fuera de
  UFW, así que el filtro real del 443 debe estar en el firewall de la nube o del cliente.

## Primera instalación
```bash
cd infra/ansible
cp inventario/ejemplo.yml inventario/acme.local.yml           # no se versiona
mkdir -p group_vars/acme && cp group_vars/vault.yml.example group_vars/acme/vault.yml
# llena los valores (openssl rand -base64 32) y cifra:
ansible-vault encrypt group_vars/acme/vault.yml               # contraseña en 1Password › Clientes-acme
ansible-playbook -i inventario/acme.local.yml site.yml --ask-vault-pass
```
1. La **primera** ejecución entra con el usuario de la imagen (`ansible_user: ubuntu`); SSH lo sigue
   permitiendo para no dejarte fuera.
2. Al terminar, cambia en el inventario `ansible_user: sca-admin` y vuelve a ejecutar: el usuario
   inicial queda fuera de `AllowUsers`.
3. Resultado de Lynis en `evidencias/<host>/` (guárdalo como evidencia para el cliente).
4. Crea el primer administrador con el servicio `tools`:
   en `/opt/sca`, `docker compose -f docker-compose.prod.yml --env-file /etc/sca/env.prod --profile tools run --rm --no-build tools`
   (usa la imagen publicada `sca-tools` del inventario).

## Operación
| Tarea | Comando |
|---|---|
| Actualizar versión (cambia las imágenes por digest en el inventario) | `ansible-playbook -i inventario/acme.local.yml site.yml --tags sca --ask-vault-pass` |
| Revisar sin cambiar nada | agregar `--check --diff` |
| Solo endurecimiento / auditoría | `--tags endurecimiento` · `--tags auditoria` |
| Editar secretos | `ansible-vault edit group_vars/acme/vault.yml` y luego `--tags sca` |
| Verificar desde fuera | `bash scripts/healthcheck.sh https://acme.<dominio>` |

Reversión: vuelve a poner el digest anterior en el inventario y ejecuta `--tags sca`
(`docs/despliegue/runbooks/01_despliegue_y_reversion.md`).

## Calidad
```bash
ansible-playbook -i inventario/ejemplo.yml site.yml --syntax-check
ansible-lint --profile production
```
