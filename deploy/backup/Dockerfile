# syntax=docker/dockerfile:1
# Servicio de respaldos (SEC-018, D-S26): herramientas de PostgreSQL 16 + Node (copiado de la
# imagen oficial, misma base Alpine) + age y SDK de S3. Sin apk: todo viene de imágenes fijadas.
ARG PG_IMAGE=postgres:16-alpine@sha256:7f634ea2234cfa863bbc86534c76263ad759af36bd36c1354d486f512efd279d
ARG NODE_IMAGE=node:22-alpine@sha256:c6834eda01ece9cb38a4d7fac12d334f212bc6361196d8f2346a79ee2b8677bf

FROM ${NODE_IMAGE} AS deps
WORKDIR /opt/respaldo
COPY package.json package-lock.json ./
RUN --mount=type=secret,id=ca,required=false \
    if [ -s /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca npm_config_cafile=/run/secrets/ca; fi; \
    npm ci --omit=dev --no-audit --no-fund

FROM ${NODE_IMAGE} AS node

FROM ${PG_IMAGE}
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /opt/respaldo
COPY --from=deps /opt/respaldo/node_modules ./node_modules
COPY package.json *.mjs ./
# Volúmenes nuevos heredan el dueño postgres (uid 70): el servicio no corre como root
# gosu (del entrypoint oficial de postgres) no se usa aquí y arrastra CVE de Go: se quita (Trivy, SEC-019)
RUN rm -f /usr/local/bin/gosu \
 && mkdir -p /backups /trabajo && chown 70:70 /backups /trabajo && chmod 0700 /backups /trabajo \
 && node -e "require('node:crypto'); import('age-encryption').then(()=>process.exit(0))"
USER 70:70
ENV BACKUP_DIR=/backups BACKUP_WORK_DIR=/trabajo
HEALTHCHECK --interval=5m --timeout=10s --start-period=2m CMD ["node", "/opt/respaldo/salud.mjs"]
ENTRYPOINT ["node", "/opt/respaldo/respaldo.mjs"]
