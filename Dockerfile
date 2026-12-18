# syntax=docker/dockerfile:1

# ─── Build ───────────────────────────────────────────────────────────────
FROM node:22-slim AS build
WORKDIR /app

# Install dependencies first, to benefit from the cache.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci

COPY . .
# apps/server/node_modules holds prod dependencies whose version differs from the one
# hoisted to the root (e.g. esbuild): create it so the runtime COPY never breaks.
RUN npm run build && npm prune --omit=dev && mkdir -p apps/server/node_modules

# ─── Runtime ─────────────────────────────────────────────────────────────
FROM node:22-slim AS runtime
ENV NODE_ENV=production
# Artifact content on disk when no bucket is configured: mount a volume on /data.
ENV STORAGE_DIR=/data/content
WORKDIR /app
RUN mkdir -p /data/content && chown -R node:node /data

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist

USER node
EXPOSE 8080
# Same image for the migration job: node apps/server/dist/migrate.js
CMD ["node", "apps/server/dist/main.js"]
