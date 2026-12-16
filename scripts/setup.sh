#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
if [[ -e .env ]]; then echo "Keeping existing .env"; exit 0; fi
domain=${1:-localhost}
[[ $domain =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ]] || { echo "Use a plain hostname" >&2; exit 1; }
db=$(openssl rand -hex 32)
admin=$(openssl rand -hex 32)
set -C
printf 'DOMAIN=%s\nDB_PASSWORD=%s\nADMIN_PASSWORD=%s\n' "$domain" "$db" "$admin" > .env
