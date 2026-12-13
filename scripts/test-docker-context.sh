#!/usr/bin/env bash
# Utilise des fichiers factices et le moteur Docker, sans copier de données locales.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
mkdir "$work/context"
cp "$root/.dockerignore" "$work/context/"

required=(VERSION backend/server.js backend/package-lock.json shared/session-rules.js
  frontend/scripts/prepare-mediapipe.mjs frontend/src/main.jsx frontend/public/licenses/inter.txt)
excluded=(backend/integration/security-flow.integration.mjs backend/test/fixture.js
  backend/tools/decrypt-backup.mjs frontend/tests/e2e/example.spec.mjs frontend/test/example.js
  frontend/src/lib/example.test.js frontend/public/mediapipe-local/model.task
  .env.production.example backend/.env.production backend/import-data.json
  backend/sub/data.private.json backend/sub/backup.dump backend/sub/private.key
  docs/imports/data.json .github/workflows/deploy.yml scripts/local.sh tools/import.js deploy/example.sh)

for path in "${required[@]}" "${excluded[@]}"; do
  mkdir -p "$work/context/$(dirname "$path")"
  touch "$work/context/$path"
done
docker build --network=none --output "type=local,dest=$work/result" -f - "$work/context" <<'DOCKER'
FROM scratch
COPY . /
DOCKER
for path in "${required[@]}"; do
  [[ -f "$work/result/$path" ]] || { echo "Fichier requis absent : $path" >&2; exit 1; }
done
for path in "${excluded[@]}"; do
  [[ ! -e "$work/result/$path" ]] || { echo "Fichier indésirable : $path" >&2; exit 1; }
done
echo "Contexte Docker validé."
