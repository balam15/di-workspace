#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
require_db
load_credentials /data/scripts/di-inventory/credentials.sh
pgdata=/data/volumes/di-inventory-db-v130
install -d -m 0700 "$pgdata"
if docker container inspect "$DB_CONTAINER" >/dev/null 2>&1; then
  [[ $(docker inspect --format '{{.State.Running}}' "$DB_CONTAINER") == true ]] || docker start "$DB_CONTAINER" >/dev/null
else
  docker pull "$DB_IMAGE" >/dev/null
  POSTGRES_PASSWORD="$DB_PASSWORD" docker run -d --name "$DB_CONTAINER" \
    -e POSTGRES_USER="$DB_USER" -e POSTGRES_PASSWORD -e POSTGRES_DB="$DB_NAME" \
    -e POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 \
    -p "$DB_HOST:$DB_PORT:5432" -v "$pgdata:/var/lib/postgresql/data:Z" \
    --restart=unless-stopped "$DB_IMAGE" >/dev/null
fi
for ((i=0;i<60;i++)); do
  if docker exec "$DB_CONTAINER" pg_isready -U "$DB_USER" -d "$DB_NAME" >/dev/null 2>&1; then
    PGPASSWORD="$DB_PASSWORD" docker exec -e PGPASSWORD "$DB_CONTAINER" psql -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 -Atc 'SELECT current_database();' && { echo '[SUCCESS] PostgreSQL ready'; exit 0; }
  fi
  sleep 2
done
fail 'DB not ready or configured password does not match existing DB'
