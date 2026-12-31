#!/usr/bin/env bash
# Build and (re)start the DeenX stack. Safe to run again for every update.
# Touches only the "deenx" compose project — other containers, images,
# volumes and sites on this server are left alone.
# Database migrations run automatically when the backend starts.
set -euo pipefail
cd "$(dirname "$0")"

COMPOSE="docker compose --env-file .env.production"

if [[ ! -f .env.production ]]; then
  echo "❌ .env.production missing — copy .env.production.example and fill it first."
  exit 1
fi
if grep -qE "^[^#]*CHANGE_ME" .env.production; then
  echo "❌ .env.production still contains CHANGE_ME values:"; grep -nE "^[^#]*CHANGE_ME" .env.production | cut -d= -f1
  exit 1
fi

PORT="$(grep -E '^DEENX_HTTP_PORT=' .env.production | cut -d= -f2 || true)"; PORT="${PORT:-8090}"
if ss -ltnH "sport = :$PORT" 2>/dev/null | grep -q . && ! docker ps --format '{{.Names}}' | grep -qx deenx_nginx; then
  echo "❌ Port $PORT is already used by another program. Set DEENX_HTTP_PORT=<free port> in .env.production."
  exit 1
fi

if [[ "${1:-}" != "--no-pull" && -d .git ]]; then
  echo "⬇️  Pulling latest code..."
  git pull --ff-only
fi

echo "🔨 Building one image at a time at low priority, so other sites on this server stay fast (first time 5–15 minutes)..."
COMPOSE_PARALLEL_LIMIT=1 nice -n 15 $COMPOSE build
echo "🚀 Starting..."
$COMPOSE up -d --remove-orphans
# Rebuilt frontend/backend containers can come back on a new internal IP;
# nginx resolves them only at start, so restart it (DeenX's own router only).
$COMPOSE restart nginx

echo "⏳ Waiting for the backend to become healthy..."
for _ in $(seq 1 40); do
  if $COMPOSE exec -T backend curl -fs http://localhost:8000/api/v1/ping > /dev/null 2>&1; then
    echo "✅ Backend healthy"
    if curl -fs "http://127.0.0.1:$PORT/" -o /dev/null; then echo "✅ Frontend answering on 127.0.0.1:$PORT"; fi
    # remove only DeenX's own old build layers
    docker image prune -f --filter "label=com.docker.compose.project=deenx" > /dev/null 2>&1 || true
    $COMPOSE ps
    echo "✅ Done!"
    exit 0
  fi
  sleep 5
done

echo "❌ Backend did not become healthy — last logs:"
$COMPOSE logs backend --tail=80
exit 1
