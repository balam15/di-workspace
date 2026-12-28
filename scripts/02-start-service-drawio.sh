#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
require_node; require_gfs
valid_tag "${1:-1.0.1}"
tag=${1:-1.0.1}
replace_container "$DRAWIO_NAME" "$DRAWIO_IMAGE:$tag" "http://127.0.0.1:$DRAWIO_PORT/healthz" \
  -e 'FRAME_ANCESTORS=https://repo.maybank.co.id' \
  -p "$DRAWIO_PORT:8080" --restart=unless-stopped --memory=256m --cpus=0.5
