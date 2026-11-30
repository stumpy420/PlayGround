#!/usr/bin/env bash
# Capture desktop + mobile screenshots of the running preview.
# Requires CAPTURE_URL and CAPTURE_DIR (kept outside the project source).
set -euo pipefail
cd "$(dirname "$0")"

: "${CAPTURE_URL:?CAPTURE_URL is required}"
: "${CAPTURE_DIR:?CAPTURE_DIR is required}"

PROJECT_DIR="$PWD"
export PROJECT_DIR CAPTURE_URL CAPTURE_DIR

/usr/bin/time -p mkdir -p "$CAPTURE_DIR"
/usr/bin/time -p node "$PROJECT_DIR/scripts/capture.mjs"
