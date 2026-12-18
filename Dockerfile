# syntax=docker/dockerfile:1

# ─── Build ───────────────────────────────────────────────────────────────
FROM node:22-slim AS build
WORKDIR /app

# Installer d'abord les dépendances, pour profiter du cache.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci

COPY . .
# apps/server/node_modules accueille les dépendances de prod dont la version diffère de celle
# remontée à la racine (ex. esbuild) : le créer pour que le COPY du runtime ne casse jamais.
RUN npm run build && npm prune --omit=dev && mkdir -p apps/server/node_modules

# ─── Runtime ─────────────────────────────────────────────────────────────
FROM node:22-slim AS runtime
ENV NODE_ENV=production
# Contenus des artefacts sur le disque si aucun bucket n'est configuré : montez un volume sur /data.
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
# Même image pour le job de migration : node apps/server/dist/migrate.js
CMD ["node", "apps/server/dist/main.js"]
