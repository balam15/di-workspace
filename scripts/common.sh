#!/usr/bin/env bash
set -euo pipefail
set +x
umask 077
BASE=/data-app/config/di-inventory
NODE=$(hostname -s | tr '[:upper:]' '[:lower:]')
DB_HOST=10.230.89.11
DB_PORT=5437
APP_PORT=3210
DRAWIO_PORT=3201
DB_NAME=di_inventory
DB_USER=di_inventory
APP_NAME=di-inventory-v130
DRAWIO_NAME=di-inventory-drawio
DB_CONTAINER=di-inventory-db-v130
DB_IMAGE=repo.maybank.co.id/docker-infra/postgresecure:17.5-alpine
APP_IMAGE=repo.maybank.co.id/docker-infra/di-inventory
DRAWIO_IMAGE=repo.maybank.co.id/docker-infra/di-inventory-drawio
fail(){ printf '[ERROR] %s\n' "$*" >&2; exit 1; }
require_gfs(){ [[ $(findmnt -n -o FSTYPE --mountpoint /data-app) == gfs2 ]] || fail 'GFS2 /data-app not mounted'; }
require_node(){ case "$NODE" in devnexusrepo01|devnexusrepo02) ;; *) fail "Unexpected node $NODE";; esac; }
require_db(){ [[ "$NODE" == devdbgitlab01 ]] || fail 'Run only on DEVDBGITLAB01'; }
load_credentials(){ local file=$1; [[ -f "$file" && ! -L "$file" ]] || fail "Missing local credentials: $file"; [[ $(stat -c '%u:%a' "$file") == 0:600 ]] || fail "Require root:root ownership and chmod 600: $file"; source "$file"; [[ ${DB_PASSWORD:-} =~ ^[A-Za-z0-9]{16,128}$ ]] || fail 'DB_PASSWORD must be 16-128 alphanumeric characters'; }
wait_http(){ local url=$1; for ((i=0;i<100;i++)); do if curl --noproxy '*' -fsS --max-time 3 "$url" >/dev/null 2>&1; then return 0; fi; sleep 2; done; return 1; }
valid_tag(){ [[ ${1:-} =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || fail 'Invalid image tag'; }
# Pull before replacing, retain last container until new readiness passes.
replace_container(){ local name=$1 image=$2 url=$3; shift 3; local previous="${name}-rollback-$(date +%s)-$$" had=0;
  podman pull "$image" >/dev/null
  if podman container exists "$name"; then
    [[ $(podman inspect --format '{{.State.Running}}' "$name") == true ]] || fail "$name exists but is stopped; inspect before replacement"
    podman stop --time 30 "$name" >/dev/null
    if ! podman rename "$name" "$previous"; then podman start "$name" >/dev/null; fail 'Rename failed'; fi
    had=1
  fi
  if podman run -d --name "$name" "$@" "$image" >/dev/null && wait_http "$url"; then
    if ((had)); then echo "[SUCCESS] $name ready; previous container retained: $previous"; else echo "[SUCCESS] $name ready"; fi
  else
    podman rm -f "$name" >/dev/null 2>&1 || true
    if ((had)); then
      podman rename "$previous" "$name"; podman start "$name" >/dev/null
      wait_http "$url" || fail 'Rollback health check failed'
      fail 'Replacement failed; previous container restored'
    fi
    fail 'First deployment failed; review server/container logs'
  fi
}
