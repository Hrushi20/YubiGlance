# YubiKey Visualizer

Native macOS Menu Bar app built with **Tauri v2 + `window-vibrancy` + React + TypeScript + Tailwind CSS**.

## Project Structure

```text
src/
  App.tsx                        # Menu bar preview stage (browser) & Tauri root
  components/
    ControlCenterPopover.tsx     # Main popover composer
    ActionTiles.tsx              # 2x2 instant Control Center action tiles
    TraysSection.tsx             # Collapsible 2FA, Passkeys & Backup Diff trays
    YubiKeyIllustration.tsx      # Hardware SVG silhouettes
    MiniRing.tsx                 # Capacity ring gauge
  lib/yubikey.ts                 # Tauri IPC bridge, diff & Markdown export
  data/mockKeys.ts               # Multi-model simulator fixtures
  types/yubikey.ts               # Shared TypeScript types
src-tauri/
  src/
    lib.rs                       # Tauri setup, vibrancy, tray & command handlers
    ykman/
      mod.rs                     # Sidecar/CLI resolver & hardware scan facade
      parsers.rs                 # Pure stdout parsers + unit tests
      types.rs                   # Serializable structs matching TS types
  tauri.sidecar.conf.json        # Release merge config for bundled ykman sidecar
scripts/
  bundle-ykman.sh                # Builds standalone ykman sidecar binary
```

## Development

```bash
# Install dependencies
npm install

# Browser preview (with Multi-Model Simulator, accessible over Tailscale)
npm run dev

# Full macOS / Linux desktop dev
npm run tauri dev
```

## Packaging with Bundled `ykman` (Zero-Install for Users)

```bash
# 1. Build standalone ykman sidecar binary for your target architecture
./scripts/bundle-ykman.sh

# 2. Build the Tauri app with the sidecar bundled inside
npm run tauri:build:bundled
```
