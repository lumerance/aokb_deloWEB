#!/bin/bash
set -euo pipefail

/app/gateway-tls.sh
nginx -e stderr -t
children=()
stop() {
    trap - TERM INT EXIT
    kill -TERM "${children[@]}" 2>/dev/null || true
    wait || true
}
trap stop EXIT
trap 'exit 0' TERM INT
python3 -B -m uvicorn api_service:app --app-dir backend --host 127.0.0.1 --port 8000 --no-access-log &
children+=("$!")
nginx -e stderr -g 'daemon off;' &
children+=("$!")

# Both processes are essential, even a clean unexpected exit requires restart.
wait -n || true
echo 'API or nginx exited, stopping the server container' >&2
exit 1
