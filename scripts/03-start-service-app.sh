#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
require_node; require_gfs
valid_tag "${1:-1.3.0-rc3-slim}"
tag=${1:-1.3.0-rc3-slim}
load_credentials "$BASE/credentials.sh"
[[ ${APP_SECRET:-} =~ ^[[:xdigit:]]{64,128}$ ]] || fail 'APP_SECRET must be 64-128 random hex characters'
ADMIN_PASSWORD=${ADMIN_PASSWORD:-}
[[ ${#ADMIN_PASSWORD} -ge 14 && "$ADMIN_PASSWORD" != REPLACE* ]] || fail 'Set unique initial admin password (14+ characters)'
export DATABASE_URL="postgresql://$DB_USER:$DB_PASSWORD@$DB_HOST:$DB_PORT/$DB_NAME?schema=public"
export APP_SECRET ADMIN_PASSWORD
# DI Workspace approved corporate CA trust (Office HTTPS)
office_ca=/data/di-workspace-trust/repo-ca.pem
office_tls_args=()
if [[ -s "$office_ca" ]]; then
  office_tls_args=(-v "$office_ca:/run/di-workspace-office-ca.pem:ro,z" -e NODE_EXTRA_CA_CERTS=/run/di-workspace-office-ca.pem)
else
  echo '[WARNING] Approved Office CA not provisioned on this host' >&2
fi
replace_container "$APP_NAME" "$APP_IMAGE:$tag" "http://127.0.0.1:$APP_PORT/di-inventory/api/health/ready" \
  "${office_tls_args[@]}" \
  -e DATABASE_URL -e APP_SECRET -e ADMIN_PASSWORD -e ADMIN_USERNAME=admin \
  -e COOKIE_SECURE=true -e DRAWIO_URL=https://repo.maybank.co.id/di-drawio \
  -e ALLOW_DEMO_RESEED=false -e IMPORT_MASTER=false \
  -p "$APP_PORT:3000" --restart=unless-stopped --memory=1024m --cpus=2
# DI Workspace Office preview network
# Internal worker is optional for inventory; if unavailable, only Office preview fails.
if podman network exists di-office-preview; then
  if ! podman inspect --format '{{json .NetworkSettings.Networks}}' "$APP_NAME" | grep -Fq '"di-office-preview"'; then
    podman network connect di-office-preview "$APP_NAME" || echo '[WARNING] Office preview network not connected' >&2
  fi
else
  echo '[WARNING] Office renderer network not installed' >&2
fi
unset DATABASE_URL APP_SECRET ADMIN_PASSWORD DB_PASSWORD
