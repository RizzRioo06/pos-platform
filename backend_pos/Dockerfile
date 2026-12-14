FROM node:22-bookworm-slim AS build

WORKDIR /app

RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
COPY src ./src
COPY scripts/admin/resetAdmin.ts ./scripts/admin/resetAdmin.ts

RUN npm run prisma:generate && npm run build

FROM node:22-bookworm-slim AS runtime-base

WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
# Keep installation tooling out of the app runtime; compiled code starts with Node directly.
RUN npm ci --omit=dev && npm cache clean --force \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
       /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
COPY --chown=node:node prisma ./prisma
COPY --chmod=755 docker-entrypoint.sh ./docker-entrypoint.sh
RUN sed -i 's/\r$//' ./docker-entrypoint.sh && chmod 755 ./docker-entrypoint.sh

USER root

EXPOSE 4000

ENTRYPOINT ["/bin/sh", "./docker-entrypoint.sh"]
CMD ["node", "dist/src/server.js"]

FROM runtime-base AS clean-runtime
RUN mkdir -p /app/public/uploads && chown node:node /app/public/uploads

FROM build AS hosted-tools
COPY scripts/hosting ./scripts/hosting
RUN mkdir -p /app/demo && chown node:node /app/demo \
    && mkdir -p dist/prisma/demo/assets && cp prisma/demo/assets/* dist/prisma/demo/assets/ \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
       /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
USER node
ENTRYPOINT ["node", "scripts/hosting/init.mjs"]

FROM runtime-base AS hosted-runtime
COPY --from=build --chown=node:node /app/prisma/demo/assets /app/dist/prisma/demo/assets
RUN mkdir -p /app/demo && chown node:node /app/demo
USER node
ENTRYPOINT []
CMD ["node", "dist/src/server.js"]

FROM runtime-base AS runtime
COPY --chown=node:node public ./public
