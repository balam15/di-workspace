#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
require_node; require_gfs
valid_tag "${1:-1.0.0-rc1-slim}"
tag=${1:-1.0.0-rc1-slim}
replace_container di-workspace-editor "repo.maybank.co.id/docker-infra/di-workspace-editor:$tag" "http://127.0.0.1:3202/healthz" \
  -p 3202:8080 --restart=unless-stopped --memory=256m --cpus=0.5
