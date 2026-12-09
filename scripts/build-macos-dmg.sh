#!/usr/bin/env bash
set -euo pipefail

# Builds a standalone macOS .dmg for YubiGlance with the `ykman` sidecar bundled.
# Optional Apple signing & notarization is picked up automatically by Tauri when
# APPLE_SIGNING_IDENTITY, APPLE_ID, APPLE_PASSWORD, and APPLE_TEAM_ID are set.
#
# Usage:
#   ./scripts/build-macos-dmg.sh                        # current Mac arch
#   ./scripts/build-macos-dmg.sh aarch64-apple-darwin   # Apple Silicon
#   ./scripts/build-macos-dmg.sh x86_64-apple-darwin    # Intel Mac

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: macOS .dmg builds must run on macOS (Darwin)." >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="${1:-$(rustc -vV | awk '/host:/ {print $2}')}"

cd "$ROOT_DIR"

echo "==> Installing dependencies & building frontend..."
npm ci
npm run build

echo "==> Bundling standalone ykman sidecar for $TARGET..."
"$ROOT_DIR/scripts/bundle-ykman.sh" "$TARGET"

echo "==> Building YubiGlance .dmg for $TARGET..."
npx tauri build \
  --target "$TARGET" \
  --bundles dmg \
  --config src-tauri/tauri.sidecar.conf.json

echo ""
echo "Done! Output .dmg:"
ls -lh "$ROOT_DIR/src-tauri/target/$TARGET/release/bundle/dmg/"*.dmg
