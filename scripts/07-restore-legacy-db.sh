#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
require_db
[[ $# == 1 && -s "$1" ]] || fail 'Usage: 07-restore-legacy-db.sh /path/to/legacy.dump'
n=$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -Atc "SELECT count(*) FROM pg_tables WHERE schemaname='public';")
[[ "$n" == 0 ]] || fail 'Target DB is not empty'
docker exec -i "$DB_CONTAINER" pg_restore -l < "$1" >/dev/null
read -rp 'Type RESTORE-EMPTY-DB to confirm: ' confirm
[[ "$confirm" == RESTORE-EMPTY-DB ]] || fail 'Cancelled'
docker exec -i "$DB_CONTAINER" pg_restore -U "$DB_USER" -d "$DB_NAME" --no-owner --no-acl --exit-on-error --single-transaction < "$1"
echo '[SUCCESS] Restore complete. Preserve original APP_SECRET for encrypted configuration; migration requires separate validation.'
