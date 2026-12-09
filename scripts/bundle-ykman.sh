#!/usr/bin/env bash
set -euo pipefail

# Bundles Yubico's open-source `ykman` CLI into a standalone Tauri sidecar
# binary at `src-tauri/binaries/ykman-<target-triple>` so end users do NOT
# need Homebrew or Python installed.

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGET_TRIPLE="${1:-$(rustc -vV | awk '/host:/ {print $2}')}"
OUT_DIR="$ROOT_DIR/src-tauri/binaries"
BUILD_VENV="$ROOT_DIR/.ykman-build-venv"

echo "Building standalone ykman sidecar for $TARGET_TRIPLE..."

python3 -m venv "$BUILD_VENV"
"$BUILD_VENV/bin/pip" install --quiet --upgrade pip yubikey-manager pyinstaller

# Create tiny entrypoint that invokes ykman CLI and supports `--pin-stdin`
# so the FIDO PIN is piped over stdin and never appears in OS process argv.
ENTRYPOINT="$BUILD_VENV/ykman_entry.py"
cat <<'EOF' > "$ENTRYPOINT"
import sys
from ykman._cli.__main__ import main

if __name__ == "__main__":
    if "--pin-stdin" in sys.argv:
        idx = sys.argv.index("--pin-stdin")
        pin = sys.stdin.readline().rstrip("\r\n")
        sys.argv[idx : idx + 1] = ["--pin", pin]
    main()
EOF

"$BUILD_VENV/bin/pyinstaller" \
  --onefile \
  --name "ykman-$TARGET_TRIPLE" \
  --distpath "$OUT_DIR" \
  --workpath "$BUILD_VENV/work" \
  --specpath "$BUILD_VENV" \
  --collect-all ykman \
  --collect-all yubikit \
  "$ENTRYPOINT"

chmod +x "$OUT_DIR/ykman-$TARGET_TRIPLE"
rm -rf "$BUILD_VENV"

echo "Done: $OUT_DIR/ykman-$TARGET_TRIPLE"
echo "Now build with: npm run tauri:build:bundled"
