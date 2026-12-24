#!/usr/bin/env bash
set -euo pipefail

# Bundles Yubico's open-source `ykman` CLI into a fast-starting standalone
# `--onedir` bundle at `src-tauri/binaries/ykman-bundle/` so end users do NOT
# need Homebrew or Python installed, and `ykman` never pays `--onefile`
# decompression overhead on every invocation.

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGET_TRIPLE="${1:-$(rustc -vV | awk '/host:/ {print $2}')}"
OUT_DIR="$ROOT_DIR/src-tauri/binaries"
BUNDLE_DIR="$OUT_DIR/ykman-bundle"
BUILD_VENV="$ROOT_DIR/.ykman-build-venv"

echo "Building standalone ykman (--onedir) bundle for $TARGET_TRIPLE..."

rm -rf "$BUNDLE_DIR" "$OUT_DIR/ykman-$TARGET_TRIPLE"
mkdir -p "$OUT_DIR"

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
  --onedir \
  --noconfirm \
  --name "ykman" \
  --contents-directory "_internal" \
  --distpath "$OUT_DIR" \
  --workpath "$BUILD_VENV/work" \
  --specpath "$BUILD_VENV" \
  --collect-all ykman \
  --collect-all yubikit \
  "$ENTRYPOINT"

mv "$OUT_DIR/ykman" "$BUNDLE_DIR"
chmod +x "$BUNDLE_DIR/ykman"
rm -rf "$BUILD_VENV"

echo "Done: $BUNDLE_DIR/ykman"
echo "Now build with: npm run tauri:build:bundled"
