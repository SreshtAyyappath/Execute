#!/bin/sh
set -eu
umask 077
dir=${1:-backups}
mkdir -p "$dir"
out="$dir/execute-$(date -u +%Y%m%dT%H%M%SZ).dump"
tmp=$(mktemp "$dir/.dump.XXXXXX")
trap 'rm -f "$tmp"' EXIT
docker compose exec -T db pg_dump -U postgres -Fc --exclude-table-data=public.sessions execute > "$tmp"
docker compose exec -T db pg_restore -l < "$tmp" >/dev/null
mv "$tmp" "$out"
echo "$out"
