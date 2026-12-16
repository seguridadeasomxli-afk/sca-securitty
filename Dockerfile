# syntax=docker/dockerfile:1
# SEC-017 (D-S25): imágenes fijadas por digest (un tag cambia de contenido; el digest no) y
# final distroless: sin shell, sin gestor de paquetes, usuario no root. Dependabot propone
# las actualizaciones de digest (.github/dependabot.yml).
ARG BUILD_IMAGE=node:22-bookworm@sha256:a9d1a8d55c021ed343f07bf360b214da01a663c00e1ea1ab925e64b296611a31
ARG RUNTIME_IMAGE=gcr.io/distroless/nodejs22-debian12:nonroot@sha256:13593b7570658e8477de39e2f4a1dd25db2f836d68a0ba771251572d23bb4f8e

# Imagen completa solo para compilar (ya trae openssl y certificados: sin apt-get).
# CA corporativa opcional para el proxy de la red de compilación:
#   docker build --secret id=ca,src=ca.crt ...
FROM ${BUILD_IMAGE} AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN --mount=type=secret,id=ca,required=false \
    if [ -s /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca npm_config_cafile=/run/secrets/ca; fi; \
    npm ci --no-audit --no-fund

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate && npm run build

# CLI de Prisma aislada para `migrate deploy` al arrancar: misma versión que el lockfile y los
# overrides de seguridad que le aplican (SEC-004); no se mezcla con node_modules de la app.
FROM base AS prisma-cli
WORKDIR /opt/prisma-cli
COPY package.json package-lock.json /tmp/
RUN --mount=type=secret,id=ca,required=false \
    if [ -s /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca npm_config_cafile=/run/secrets/ca; fi; \
    node -e "\
const l=require('/tmp/package-lock.json'),p=require('/tmp/package.json');\
const o=Object.fromEntries(Object.entries(p.overrides||{}).filter(([,v])=>typeof v==='string'&&!v.startsWith('\$')));\
require('fs').writeFileSync('package.json',JSON.stringify({private:true,dependencies:{prisma:l.packages['node_modules/prisma'].version},overrides:o}));" \
 && npm install --omit=dev --no-audit --no-fund && rm -f /tmp/package.json /tmp/package-lock.json

# Directorios escribibles con dueño 65532 (usuario nonroot de distroless)
FROM base AS dirs
RUN mkdir -p /out/storage /out/cache && chown -R 65532:65532 /out && chmod 0750 /out/storage

FROM ${RUNTIME_IMAGE} AS runner
LABEL org.opencontainers.image.title="SCA Control de Accesos" \
      org.opencontainers.image.source="https://github.com/seguridadeasomxli-afk/sca-securitty" \
      org.opencontainers.image.licenses="UNLICENSED"
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
# El código queda de root (solo lectura para la app); solo storage y la caché son escribibles
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder /app/scripts/docker-entrypoint.mjs ./docker-entrypoint.mjs
COPY --from=prisma-cli /opt/prisma-cli/node_modules /opt/prisma-cli/node_modules
COPY --from=dirs --chown=65532:65532 /out/storage /app/storage
COPY --from=dirs --chown=65532:65532 /out/cache /app/.next/cache
USER 65532:65532
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
# Migra con el rol DUEÑO y arranca la app con el rol de mínimo privilegio (SEC-020)
CMD ["docker-entrypoint.mjs"]
