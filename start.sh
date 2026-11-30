#!/usr/bin/env bash
# Build the static game into PROJECT_DIR/dist and serve it in the foreground.
# Only source and build output live in the project; worker metadata goes to
# OPENCODE_WEB_DIR and capture evidence goes to CAPTURE_DIR.
set -euo pipefail
cd "$(dirname "$0")"

PROJECT_DIR="$PWD"
PORT="${PORT:-3000}"
DIST_DIR="$PROJECT_DIR/dist"
WEB_DIR="${OPENCODE_WEB_DIR:-/home/runner/work/_temp/omgithub-web}"
PUBLIC_DIR="$WEB_DIR/deployment-output.json"

# 1. Dependencies (this project has no runtime deps, but stay correct if a
#    package manifest is added later).
if [[ -f package.json ]]; then
  if [[ -f package-lock.json ]]; then
    /usr/bin/time -p npm ci --no-audit --no-fund
  else
    /usr/bin/time -p npm install --no-audit --no-fund
  fi
fi

# 2. Build: copy the static source into dist/ so the served tree is exactly
#    the built artifact and never mixed with source or capture output.
/usr/bin/time -p rm -rf "$DIST_DIR"
/usr/bin/time -p mkdir -p "$DIST_DIR"
/usr/bin/time -p cp index.html styles.css "$DIST_DIR"/
/usr/bin/time -p cp -R src vendor fonts "$DIST_DIR"/

# 3. Publish the deployment contract consumed by the controller.
/usr/bin/time -p mkdir -p "$WEB_DIR"
/usr/bin/time -p /usr/bin/printf '{"project":"%s","directory":"%s"}\n' \
  "$PROJECT_DIR" "$DIST_DIR" > "$PUBLIC_DIR"

# 4. Serve in the foreground on PORT (default 3000).
export PORT DIST_DIR
exec /usr/bin/time -p node "$PROJECT_DIR/scripts/serve.mjs"
