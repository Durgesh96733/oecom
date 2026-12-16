# Production image: non-root, no secrets baked in, dependency scripts disabled.
# Pin the base images by digest before going live (see docs/PRE-LAUNCH-CHECKLIST.md).
FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Build-time placeholders only (docker/build.env, generated); real secrets are provided at runtime.
RUN set -a && . ./docker/build.env && set +a && \
    pnpm exec prisma generate --schema prisma/schema.postgres.prisma && pnpm exec next build

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json /app/next.config.ts ./
# Private file storage (used by modules that store uploads, e.g. digital products). Mount a
# persistent volume here in production; it is outside the web root and owned by the app user.
RUN mkdir -p /app/storage && chown node:node /app/storage
ENV STORAGE_DIR=/app/storage
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node_modules/.bin/next", "start", "-p", "3000"]
