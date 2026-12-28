#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
require_node; require_gfs
podman ps --filter "name=^${APP_NAME}$" --filter "name=^${DRAWIO_NAME}$"
for url in "http://127.0.0.1:$APP_PORT/di-inventory/api/health/live" "http://127.0.0.1:$APP_PORT/di-inventory/api/health/ready" "http://127.0.0.1:$DRAWIO_PORT/healthz"; do
  printf '%s: ' "$url"; curl --noproxy '*' -fsS --max-time 10 "$url"; echo
done
