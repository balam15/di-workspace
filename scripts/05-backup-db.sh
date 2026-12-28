#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
require_db
backup=/data/backup/di-inventory-v130
install -d -m 700 "$backup"
file="$backup/di_inventory-$(date +%Y%m%d-%H%M%S)-$$.dump"
tmp=$(mktemp "$backup/.backup.XXXXXX"); trap 'rm -f -- "$tmp"' EXIT
docker exec "$DB_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc --no-owner --no-acl > "$tmp"
docker exec -i "$DB_CONTAINER" pg_restore -l < "$tmp" >/dev/null
[[ -s "$tmp" ]] || fail 'Empty backup'
mv -- "$tmp" "$file"; sha256sum "$file" > "$file.sha256"
echo "[SUCCESS] $file (restore test still required)"
