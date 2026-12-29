#!/bin/sh
set -eu
export ORIGIN="${RENDER_EXTERNAL_URL:?missing Render URL}"
export SITE=":${PORT:-10000}"
export LISTEN=127.0.0.1:8080 API_UPSTREAM=127.0.0.1:8080
export EXECUTE_PUBLIC_SIGNUP="${EXECUTE_PUBLIC_SIGNUP:-1}"
export EXECUTE_REQUIRE_APPROVAL=1
export EXECUTE_APPROVER_LABEL="${EXECUTE_APPROVER_LABEL:-Sresht}"
execute migrate
execute &
api=$!
unset DATABASE_URL
caddy run --config /etc/caddy/Caddyfile &
web=$!
trap 'kill "$api" "$web" 2>/dev/null || true' EXIT
trap 'exit 0' TERM INT
wait -n
exit 1
