#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if (( $# )); then
    echo 'Для переноса базы см. docs/postgres.md' >&2
    exit 1
fi
umask 077
if [[ ! -e .env ]]; then
    set -C
    cat .env.example > .env
fi
chmod 600 .env
mkdir -p data/ipc
chmod 1777 data/ipc
echo 'Проверьте параметры внешней PostgreSQL в .env'
