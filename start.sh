#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(/usr/bin/time -p pwd -P)"
STATIC_DIR="$PROJECT_DIR/public"
PORT="${PORT:-3000}"
META_DIR="${OPENCODE_WEB_DIR:-/home/runner/work/_temp/omgithub-web}"

/usr/bin/time -p test -f "$STATIC_DIR/index.html"
/usr/bin/time -p mkdir -p "$META_DIR"
/usr/bin/time -p env PROJECT_DIR="$PROJECT_DIR" STATIC_DIR="$STATIC_DIR" META_DIR="$META_DIR" python3 - <<'PY'
import json, os
path = os.path.join(os.environ['META_DIR'], 'deployment-output.json')
with open(path, 'w', encoding='utf-8') as f:
    json.dump({'project': os.environ['PROJECT_DIR'], 'directory': os.environ['STATIC_DIR']}, f)
PY

# This game is a self-contained static app: there are no dependencies to install
# and no compilation step. Serve the checked-in static build in the foreground.
/usr/bin/time -p python3 -m http.server "$PORT" --bind 0.0.0.0 --directory "$STATIC_DIR"
