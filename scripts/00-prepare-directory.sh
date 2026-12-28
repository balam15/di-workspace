#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
require_node; require_gfs
install -d -m 0700 "$BASE" "$BASE/scripts"
if [[ ! -e "$BASE/credentials.sh" ]]; then
  install -m 600 "$(dirname "${BASH_SOURCE[0]}")/credentials.sh.example" "$BASE/credentials.sh"
fi
printf 'Edit %s locally. Do not commit real values.\n' "$BASE/credentials.sh"
