#!/usr/bin/env bash
# Prepara y arranca el SCA en modo demo (Windows con Git Bash, macOS o Linux).
# Requisitos: Docker Desktop abierto y Node.js 20 o superior.
set -euo pipefail
cd "$(dirname "$0")/.."

paso() { printf '\n\033[1;34m==> %s\033[0m\n' "$1"; }
falla() { printf '\n\033[1;31mERROR: %s\033[0m\n' "$1"; exit 1; }

paso "1/6 Revisando programas necesarios"
# En Windows, si Git Bash se abrió antes de instalar Node.js o Docker, aún no los ve:
for d in "/c/Program Files/nodejs" "/c/Program Files/Docker/Docker/resources/bin"; do
  [ -d "$d" ] && case ":$PATH:" in *":$d:"*) ;; *) PATH="$PATH:$d" ;; esac
done
export PATH
command -v node >/dev/null 2>&1 || falla "No encuentro Node.js. Instálalo desde https://nodejs.org (versión LTS) y vuelve a abrir Git Bash."
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 20 ] || falla "Tu Node.js es versión $NODE_MAJOR; se necesita 20 o superior. Instala la LTS desde https://nodejs.org"
if [ "${SKIP_DOCKER:-0}" != "1" ]; then
  command -v docker >/dev/null 2>&1 || falla "No encuentro Docker. Instala Docker Desktop desde https://www.docker.com/products/docker-desktop/"
  docker info >/dev/null 2>&1 || falla "Docker Desktop no está abierto. Ábrelo, espera a que diga 'Engine running' y vuelve a correr este script."
fi
echo "Node.js $(node -v) OK"

paso "2/6 Creando archivo de configuración (.env)"
if [ -f .env ]; then
  echo ".env ya existe; lo conservo."
  # Fase de seguridad: la aplicación usa el rol sca_app y las migraciones el dueño (sca).
  if ! grep -q '^MIGRATE_DATABASE_URL=' .env; then
    node -e '
      const fs=require("fs"); let s=fs.readFileSync(".env","utf8");
      s=s.replace(/^DATABASE_URL=.*$/m,
        "DATABASE_URL=\"postgresql://sca_app:sca_app_dev@localhost:5432/sca?schema=public\"\nMIGRATE_DATABASE_URL=\"postgresql://sca:sca@localhost:5432/sca?schema=public\"");
      fs.writeFileSync(".env",s);'
    echo ".env actualizado: la aplicación ahora entra con el rol sca_app (mínimo privilegio)."
  fi
  if ! grep -q '^SCA_DEMO_HINTS=' .env; then
    printf '\n# Demo: muestra el código 2FA de los usuarios de ejemplo en el login\nSCA_DEMO_HINTS=1\n' >> .env
  fi
else
  secreto() { node -e 'console.log(require("crypto").randomBytes(32).toString("base64"))'; }
  AUTH=$(secreto); ENC=$(secreto)
  sed -e "s|^AUTH_SECRET=.*|AUTH_SECRET=\"$AUTH\"|" \
      -e "s|^ENCRYPTION_KEY=.*|ENCRYPTION_KEY=\"$ENC\"|" \
      -e "s|^SCA_DEMO_HINTS=.*|SCA_DEMO_HINTS=1|" .env.example > .env
  echo ".env creado con secretos nuevos."
fi

if [ "${SKIP_DOCKER:-0}" != "1" ]; then
  paso "3/6 Levantando base de datos y Redis (la primera vez descarga imágenes, puede tardar)"
  # Si otro programa usa 5432/6379 (p. ej. Redis o PostgreSQL instalado en Windows), usar otro puerto
  docker compose stop postgres redis >/dev/null 2>&1 || true
  node scripts/puertos-demo.mjs || falla "No hay puertos libres para la base de datos o Redis."
  docker compose up -d postgres redis || falla "Docker no pudo levantar la base de datos. Revisa que Docker Desktop diga Engine running."
  printf "Esperando a la base de datos"
  for _ in $(seq 1 60); do
    if docker compose exec -T postgres pg_isready -U sca -d sca >/dev/null 2>&1; then echo " lista."; break; fi
    printf "."; sleep 2
  done
  docker compose exec -T postgres pg_isready -U sca -d sca >/dev/null 2>&1 || falla "La base de datos no respondió. Revisa Docker Desktop."
  bash scripts/db-roles.sh || falla "No se pudieron crear los roles de base de datos."
fi

paso "4/6 Instalando dependencias (puede tardar unos minutos)"
# npm ci instala exactamente lo de package-lock.json y nunca lo modifica (así `git pull`
# no choca con cambios locales). Si el lock no coincide, se usa npm install sin guardar.
npm ci --no-audit --no-fund || npm install --no-audit --no-fund --no-save
# npm 11+ puede omitir los scripts de instalación de dependencias; generamos el cliente de Prisma explícitamente.
npx prisma generate

paso "5/6 Creando tablas y cargando 90 días de datos de demo"
npm run db:deploy
npm run db:seed
if [ "${SKIP_DOCKER:-0}" != "1" ]; then bash scripts/db-roles.sh >/dev/null; fi  # permisos sobre tablas nuevas

if [ "${NO_START:-0}" = "1" ]; then exit 0; fi
paso "6/6 Arrancando el sistema"
printf '\n\033[1;32mAbre http://localhost:3000 en tu navegador.\033[0m\n'
echo "Usuario: superadmin   Contraseña: Demo2026!"
echo "El login pide un código 2FA: en la demo aparece en pantalla (o corre: npm run demo:codigo)."
echo "Para detenerlo presiona Ctrl + C en esta ventana."
npm run dev
