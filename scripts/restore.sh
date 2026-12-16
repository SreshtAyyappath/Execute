#!/bin/sh
set -eu
file=${1:?provide a trusted dump file}
docker compose exec -T db pg_restore -l < "$file" >/dev/null
docker compose exec -T db psql -U postgres -d execute -Atc "SELECT count(*) FROM pg_tables WHERE schemaname='public'" | grep -qx 0 || {
 echo "Restore requires an empty Execute database. Use a fresh Compose project." >&2
 exit 1
}
docker compose exec -T db pg_restore -U postgres --role=execute --no-owner --no-privileges --single-transaction -d execute < "$file"
