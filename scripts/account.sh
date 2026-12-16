#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
user=${1:?provide a username}
read -rsp "New password (12–72 bytes): " first
echo
read -rsp "Repeat password: " second
echo
[[ "$first" == "$second" ]] || { echo "Passwords differ" >&2; exit 1; }
printf '%s' "$first" | docker compose exec -T api /execute account "$user"
