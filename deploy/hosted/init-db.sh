#!/bin/sh
set -eu
# Runs only on a new dedicated hosted-demo volume. All values are generated hex secrets.
case "$DEMO_DB_PASSWORD" in *[!a-f0-9]*|'') exit 1 ;; esac
test "${#DEMO_DB_PASSWORD}" -eq 64
psql --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set=ON_ERROR_STOP=1 \
  --set=app_password="$DEMO_DB_PASSWORD" <<'SQL'
CREATE ROLE pos_hosted_demo LOGIN PASSWORD :'app_password' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION CONNECTION LIMIT 20;
REVOKE ALL ON DATABASE pos_platform_hosted_demo FROM PUBLIC;
GRANT CONNECT ON DATABASE pos_platform_hosted_demo TO pos_hosted_demo;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO pos_hosted_demo;
ALTER DEFAULT PRIVILEGES FOR ROLE pos_demo_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES ON TABLES TO pos_hosted_demo;
ALTER DEFAULT PRIVILEGES FOR ROLE pos_demo_owner IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO pos_hosted_demo;
SQL
