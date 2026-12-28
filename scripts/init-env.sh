#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
if [[ -e .env || -e data/postgres ]]; then
    echo 'Установка уже существует. Проверьте .env и data/postgres.' >&2
    exit 1
fi

if [[ $# == 0 ]]; then
    project=${COMPOSE_PROJECT_NAME:-$(basename "$PWD" | tr '[:upper:]' '[:lower:]')}
    docker info >/dev/null
    if docker volume inspect "${project}_pg-data" >/dev/null 2>&1; then
        echo 'Обнаружена прежняя база. См. docs/postgres.md перед обновлением.' >&2
        exit 1
    fi
    postgres=$(openssl rand -hex 32)
    app=$(openssl rand -hex 32)
elif [[ $# == 2 && $1 == --migrate ]]; then
    project=$2
    docker volume inspect "${project}_pg-data" >/dev/null
    if [[ -n $(docker ps -q --filter "volume=${project}_pg-data") ]]; then
        echo 'Сначала остановите старую базу.' >&2
        exit 1
    fi
    read_old() {
        docker run --rm --network none --mount "type=volume,source=${project}_db-private,target=/var/lib/postgresql/data,readonly" postgres:16-bookworm cat "/var/lib/postgresql/data/$1"
    }
    if docker volume inspect "${project}_db-private" >/dev/null 2>&1; then
        postgres=$(read_old db_admin)
        app=$(read_old db_app)
    else
        postgres=$(cat "$HOME/.delo-secrets/admin")
        app=$(cat "$HOME/.delo-secrets/app")
    fi
    [[ $postgres =~ ^[a-zA-Z0-9_-]+$ && $app =~ ^[a-zA-Z0-9_-]+$ ]] || exit 1
else
    echo 'Usage: bash scripts/init-env.sh [--migrate OLD_COMPOSE_PROJECT]' >&2
    exit 1
fi
admin=$(openssl rand -hex 24)
mkdir -p data/ipc
chmod 700 data
chmod 1777 data/ipc
mkdir data/postgres
if [[ $# == 2 ]]; then
    docker run --rm --network none \
        --mount "type=volume,source=${project}_pg-data,target=/old,readonly" \
        --mount "type=bind,source=$PWD/data/postgres,target=/var/lib/postgresql/data" \
        postgres:16-bookworm sh -ec '
            test "$(cat /old/PG_VERSION)" = 16
            test ! -e /old/postmaster.pid
            cp -a /old/. /var/lib/postgresql/data/
        '
fi
set -C
printf 'POSTGRES_PASSWORD=%s\nDELO_DB_PASSWORD=%s\nDELO_ADMIN_PASSWORD=%s\n' "$postgres" "$app" "$admin" > .env
