# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS base
# openssl: el motor de esquema de Prisma (migrate deploy) lo necesita; la app usa el adaptador pg
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npm ci

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate && npm run build

# CLI de Prisma aislada para `migrate deploy` al arrancar: misma versión que el lockfile y los
# overrides de seguridad que le aplican (SEC-004); no se mezcla con node_modules de la app.
FROM base AS prisma-cli
WORKDIR /opt/prisma-cli
COPY package.json package-lock.json /tmp/
RUN node -e "\
const l=require('/tmp/package-lock.json'),p=require('/tmp/package.json');\
const o=Object.fromEntries(Object.entries(p.overrides||{}).filter(([,v])=>typeof v==='string'&&!v.startsWith('\$')));\
require('fs').writeFileSync('package.json',JSON.stringify({private:true,dependencies:{prisma:l.packages['node_modules/prisma'].version},overrides:o}));" \
 && npm install --omit=dev --no-audit --no-fund && rm -f /tmp/package.json /tmp/package-lock.json

FROM base AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN groupadd -r app && useradd -r -g app app
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./prisma.config.ts
COPY --from=prisma-cli /opt/prisma-cli/node_modules /opt/prisma-cli/node_modules
RUN mkdir -p /app/storage && chown app:app /app/storage
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
# Migra con el rol DUENO (MIGRATE_DATABASE_URL) y arranca la app con el rol de minimo privilegio
# (DATABASE_URL = sca_app): SEC-020
CMD ["sh", "-c", "DATABASE_URL=\"${MIGRATE_DATABASE_URL:-$DATABASE_URL}\" node /opt/prisma-cli/node_modules/prisma/build/index.js migrate deploy && exec node server.js"]
