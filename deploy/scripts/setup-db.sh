#!/usr/bin/env bash
set -euo pipefail

ENV_FILE="${1:-.env.production}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

: "${SETUP_TOKEN:?SETUP_TOKEN manquant}"
# Execute inside the backend container so the maintenance route sees loopback.
docker compose --env-file "$ENV_FILE" -f docker-compose.prod.yml exec -T backend node -e '
(async () => {
  const response = await fetch("http://127.0.0.1:3000/api/setup-db", {
    method: "POST",
    headers: { "X-Setup-Token": process.env.SETUP_TOKEN || "" },
  });
  const body = await response.text();
  if (!response.ok) throw new Error("Database setup failed: HTTP " + response.status);
  console.log(body);
})().catch(error => { console.error(error.message); process.exitCode = 1; });
'
