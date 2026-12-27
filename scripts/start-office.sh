#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
command -v soffice >/dev/null || { echo "Установите LibreOffice для предпросмотра"; exit 1; }
umask 077
runtime=$(mktemp -d)
export DELO_PREVIEW_SOCKET="$runtime/office.sock"
python3 -B backend/preview.py &
worker=$!
cleanup() {
  kill "$worker" 2>/dev/null || true
  wait "$worker" || true
  unlink "$DELO_PREVIEW_SOCKET" 2>/dev/null || true
  rmdir "$runtime"
}
trap cleanup EXIT
for i in {1..50}; do
  if [ -S "$DELO_PREVIEW_SOCKET" ]; then break; fi
  sleep .1
done
[ -S "$DELO_PREVIEW_SOCKET" ] || exit 1
python3 -B backend/server.py "$@"
