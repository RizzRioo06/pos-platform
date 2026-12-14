#!/bin/sh
set -eu

mkdir -p /app/public/uploads
chown -R node:node /app/public/uploads

if [ "$(id -u)" = "0" ]; then
  exec su node -s /bin/sh -c 'exec "$0" "$@"' -- "$@"
fi

exec "$@"
