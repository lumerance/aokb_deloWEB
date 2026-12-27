#!/bin/bash
set -eu
export APP_PASSWORD="$(cat "${DELO_INIT_PASSWORD_FILE:-/run/secrets/db_app}")"
test -n "$APP_PASSWORD"
psql -v ON_ERROR_STOP=1 --username postgres --dbname delo <<'SQL'
\getenv pass APP_PASSWORD
CREATE ROLE delo_app LOGIN PASSWORD :'pass';
CREATE SCHEMA delo_app AUTHORIZATION delo_app;
ALTER ROLE delo_app IN DATABASE delo SET search_path = delo_app;
SQL
unset APP_PASSWORD
