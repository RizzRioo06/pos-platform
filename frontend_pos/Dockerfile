FROM node:22-bookworm-slim AS build

WORKDIR /app

COPY package*.json ./

RUN npm ci

COPY . .

ARG VITE_DEPLOYMENT_MODE
ARG VITE_DEPLOYMENT_ID
ARG VITE_PUBLIC_INDEXING=false
ARG VITE_API_BASE_URL
ARG VITE_SOCKET_URL
ARG VITE_CUSTOMER_BASE_URL
ARG VITE_ADMIN_HOST
ARG VITE_DEMO_MODE=false
ARG VITE_DEMO_HOSTED=false

ENV VITE_DEPLOYMENT_MODE=${VITE_DEPLOYMENT_MODE}
ENV VITE_DEPLOYMENT_ID=${VITE_DEPLOYMENT_ID}
ENV VITE_PUBLIC_INDEXING=${VITE_PUBLIC_INDEXING}
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
ENV VITE_SOCKET_URL=${VITE_SOCKET_URL}
ENV VITE_CUSTOMER_BASE_URL=${VITE_CUSTOMER_BASE_URL}
ENV VITE_ADMIN_HOST=${VITE_ADMIN_HOST}
ENV VITE_DEMO_MODE=${VITE_DEMO_MODE}
ENV VITE_DEMO_HOSTED=${VITE_DEMO_HOSTED}

RUN npm run build

FROM nginx:1.30.9-alpine3.24 AS web-runtime

RUN apk upgrade --no-cache \
    && apk add --no-cache ca-certificates

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]

FROM node:22-bookworm-slim AS hosted-gateway
# The gateway uses Node built-ins and does not need a package manager at runtime.
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
       /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
WORKDIR /app
COPY --from=build --chown=node:node /app/dist ./web
COPY --chown=node:node scripts/hosted-gateway.mjs ./gateway.mjs
USER node
EXPOSE 8080
CMD ["node", "gateway.mjs"]

FROM web-runtime AS runtime
