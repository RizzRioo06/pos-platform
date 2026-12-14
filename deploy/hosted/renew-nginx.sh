#!/bin/sh
set -eu
# Install as a Certbot deploy hook only on a host that uses systemd-managed Nginx.
nginx -t
systemctl reload nginx
