FROM node:22-bookworm-slim AS backend-build
WORKDIR /app/backend_pos
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY backend_pos/package*.json ./
RUN npm ci
COPY backend_pos/tsconfig.json backend_pos/prisma.config.ts ./
COPY backend_pos/src ./src
COPY backend_pos/prisma ./prisma
RUN npm run prisma:generate && npm run build
RUN mkdir -p dist/prisma/demo/assets && cp prisma/demo/assets/* dist/prisma/demo/assets/

FROM node:22-bookworm-slim AS frontend-build
WORKDIR /app/frontend_pos
COPY frontend_pos/package*.json ./
RUN npm ci
COPY frontend_pos/ ./
ENV VITE_DEPLOYMENT_MODE=production VITE_DEPLOYMENT_ID=pos-platform-render-demo \
    VITE_DEMO_MODE=true VITE_DEMO_HOSTED=true VITE_DEMO_RENDER=true VITE_DEMO_RENDER_BUILD=true \
    VITE_API_BASE_URL=https://pos-platform-demo.onrender.com \
    VITE_SOCKET_URL=https://pos-platform-demo.onrender.com \
    VITE_CUSTOMER_BASE_URL=https://pos-platform-demo.onrender.com \
    VITE_ADMIN_HOST="" VITE_PUBLIC_INDEXING=false
RUN npm run build

FROM node:22-bookworm-slim AS render-demo
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
WORKDIR /app
COPY LICENSE SOURCE_PROVENANCE.md /app/
COPY --from=backend-build --chown=node:node /app/backend_pos /app/backend_pos
COPY --from=frontend-build --chown=node:node /app/frontend_pos/dist /app/frontend_pos/dist
COPY --chown=node:node frontend_pos/scripts/hosted-gateway.mjs /app/frontend_pos/scripts/hosted-gateway.mjs
COPY --chown=node:node deploy/render /app/deploy/render
RUN mkdir -p /app/demo && chown node:node /app/demo
USER node
ENV NODE_ENV=production
EXPOSE 10000
CMD ["node", "deploy/render/start.mjs"]
