#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')"
SESSION="network-theme-selector-$$"
EVIDENCE_BASE="${RESUME_EVIDENCE_DIR:-${TMPDIR:-/tmp}}"
mkdir -p "$EVIDENCE_BASE"
EVIDENCE_DIR="$(mktemp -d "$EVIDENCE_BASE/network-theme-checks.XXXXXXXX")"
printf 'Evidence directory: %s\n' "$EVIDENCE_DIR"
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$ROOT" >"$EVIDENCE_DIR/local-server.log" 2>&1 &
SERVER_PID=$!

cleanup() {
  playwright-cli -s="$SESSION" close >/dev/null 2>&1 || true
  kill "$SERVER_PID" >/dev/null 2>&1 || true
  wait "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT

command -v playwright-cli >/dev/null
python3 - "$PORT" <<'PY'
import sys
import time
import urllib.request

url = f"http://127.0.0.1:{sys.argv[1]}/index.html"
for _ in range(50):
    try:
        with urllib.request.urlopen(url) as response:
            if response.status == 200:
                break
    except OSError:
        time.sleep(0.1)
else:
    raise RuntimeError("Static server did not become ready")
PY
python3 - "$ROOT/tests/browser-check.js" "$EVIDENCE_DIR/browser-check-runner.js" \
  "http://127.0.0.1:$PORT" "$EVIDENCE_DIR" <<'PY'
import json
from pathlib import Path
import sys

source, destination, url, evidence = sys.argv[1:]
script = Path(source).read_text()
assert '__RESUME_TEST_URL__' in script and '__RESUME_EVIDENCE_DIR__' in script
script = script.replace("'__RESUME_TEST_URL__'", json.dumps(url))
script = script.replace("'__RESUME_EVIDENCE_DIR__'", json.dumps(evidence))
Path(destination).write_text(script)
PY
playwright-cli -s="$SESSION" open --browser=chrome about:blank
playwright-cli -s="$SESSION" --raw run-code --filename="$EVIDENCE_DIR/browser-check-runner.js"
