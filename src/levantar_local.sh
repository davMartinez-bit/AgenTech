#!/usr/bin/env bash
# Levanta AgenTech en este computador con Linux (solo local): base de datos, Ollama, API y paneles.
#   bash src/levantar_local.sh
# Abre http://localhost:5173. Ctrl+C apaga la API y los paneles; la base sigue arriba.

set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
puerto_api="$(grep -oP '^API_PORT=\K\d+' "$src/.env" || echo 3000)"

echo "1/4 Base de datos..."
docker compose -f "$src/docker-compose.yml" up -d --wait db >/dev/null

echo "2/4 Ollama..."
curl -sf -m 3 http://127.0.0.1:11434/api/tags >/dev/null || { ollama serve >/dev/null 2>&1 & sleep 5; }

for app in api web; do
  [ -d "$src/$app/node_modules" ] || npm --prefix "$src/$app" ci --no-audit --no-fund
done

trap 'kill 0' INT TERM
echo "3/4 API en http://localhost:$puerto_api (documentación en /docs)"
npm --prefix "$src/api" run dev &
echo "4/4 Paneles en http://localhost:5173"
AGENTECH_API="http://localhost:$puerto_api" npm --prefix "$src/web" run dev &

sleep 6
xdg-open http://localhost:5173 >/dev/null 2>&1 || true
wait
