#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export DB_PASSWORD=$(openssl rand -hex 32) ADMIN_PASSWORD=$(openssl rand -hex 32) TEST_PASSWORD=$(openssl rand -hex 18)
project="execute-test-$(openssl rand -hex 8)"
stack(){ docker compose -p "$project" -f compose.yaml -f tests/compose.yaml "$@"; }
trap 'stack down -v' EXIT
ready(){
 for i in {1..90}; do
  if curl -fs http://localhost:18088/ >/dev/null && stack exec -T api /execute health; then return; fi
  sleep 2
 done
 stack logs
 exit 1
}
stack up -d --build
ready
stack exec -T db createdb -U postgres -O execute execute_test
stack run --rm --build integration
npm --prefix tests run e2e
snapshot(){
 stack exec -T db psql -At -U postgres -d execute -c 'SELECT id,title,position,completed_at FROM tasks ORDER BY id; SELECT effect FROM users;'
}
before=$(snapshot)
test -n "$before"
stack restart api
ready
test "$before" = "$(snapshot)"
stack down
stack up -d
ready
test "$before" = "$(snapshot)"
echo "Restart and volume checks passed"
# Exercise the production backup tools in separate disposable projects.
tmp=$(mktemp -d)
recovery="$project-restore"
export COMPOSE_FILE=compose.yaml:tests/compose.yaml
cleanup(){
  stack down -v
  docker compose -p "$recovery" down -v
  rm -f "$tmp"/*.dump
  rmdir "$tmp"
}
trap cleanup EXIT
dump=$(COMPOSE_PROJECT_NAME="$project" ./scripts/backup.sh "$tmp")
docker compose -p "$recovery" up -d --wait db
COMPOSE_PROJECT_NAME="$recovery" ./scripts/restore.sh "$dump"
restored=$(docker compose -p "$recovery" exec -T db psql -At -U postgres -d execute -c 'SELECT id,title,position,completed_at FROM tasks ORDER BY id; SELECT effect FROM users;')
test "$before" = "$restored"
test "$(docker compose -p "$recovery" exec -T db psql -At -U postgres -d execute -c 'SELECT count(*) FROM sessions')" = 0
echo "Backup and restore checks passed"
