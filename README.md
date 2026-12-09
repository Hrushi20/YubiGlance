# YubiKey Visualizer

**Make your YubiKey effortless to use—right from your macOS menu bar.**

YubiKeys are the gold standard for hardware security, but managing them shouldn't require memorizing terminal commands or opening heavy desktop apps. **YubiKey Visualizer** is a lightweight, open-source macOS menu bar utility built with **Tauri v2** and native **`window-vibrancy`** that lets you see what's on your key, copy 2FA codes, guard against accidental touches, and keep your backup keys in sync in one click.

---

## Project Goal

Hardware security only works when it's easy enough to use every day. The goal of this project is to make YubiKeys **visual, calm, and frictionless** for everyday Mac users and developers:
* **Glanceable:** Know your Passkey (FIDO2), 2FA (OATH), and PIV certificate capacity in half a second from the menu bar.
* **Actionable:** Toggle USB OTP Touch Guard, copy 2FA codes, and spot expiring certificates or out-of-sync backup keys without leaving your workflow.
* **Transparent:** 100% open-source and offline so you never have to blindly trust a closed binary with your security key.

---

## Features at a Glance

| Feature | What it is | Why it's useful |
| :--- | :--- | :--- |
| **Touch Guard** | 1-click toggle that mutes/unmutes the USB OTP keyboard interface (`ykman config usb --disable OTP`). | Stops accidental finger brushes (especially on YubiKey Nano) from typing `cccccc...` + Enter into Slack or code, while keeping Passkeys, 2FA, and PIV active. |
| **2FA Codes (OATH)** | Classic 6-digit rotating TOTP codes stored on your YubiKey hardware (like Google Authenticator, without a phone). | Filter and 1-click copy codes right from the menu bar with a live 30s countdown and touch-credential unlock. |
| **Passkeys (FIDO2)** | Passwordless tap-to-sign-in logins (GitHub, Google, AWS, Stripe) stored on the key. | Track slot usage (`25` on older keys, `100` on fw 5.7+) and delete unused passkeys before your key fills up. |
| **Certs (PIV)** | Hardware digital ID certificates in slots `9a`, `9c`, `9d`, `9e` (SSH logins, Git commit signing, corporate VPN). | Displays active slots, algorithms (`ECCP256`), and days left before expiry so you don't get locked out. |
| **FIDO PIN** | Hardware PIN protecting your FIDO2 Passkeys from unauthorized use or inspection. | Lock/unlock passkey listing and cleanup on demand without leaving the popover. |
| **Backup Diff** | Offline comparison between your Primary and Backup YubiKeys (stores non-secret metadata locally). | Spots exactly which Passkeys and 2FA accounts are missing from your Backup key and exports a Markdown recovery checklist. |
| **Menu Bar Telemetry** | Live status dot, slot counter, and native `window-vibrancy` Control Center popover (Light & Dark). | Stays out of your way in the top bar until clicked. |

---

## Security & Reliability

Security tools must earn trust by design:
* **100% Offline — Zero Network Calls:** The app never phones home, never sends telemetry, and never touches the internet.
* **No Secret Extraction (Hardware Enforced):** Private keys and TOTP secrets stay locked inside your YubiKey's secure element. Local offline snapshots store **only** non-secret metadata (serial numbers, account labels, and passkey domains).
* **Powered by Yubico's Official `ykman`:** Talks to hardware through Yubico's audited, open-source `yubikey-manager` (`ykman`) CLI—bundled as a standalone sidecar in release builds so end users don't need Homebrew or Python installed.
* **Automated Test Coverage:** Verified with Rust `ykman` stdout parser unit tests and an end-to-end Playwright test suite (including a stateful CLI test-server that executes real subprocess commands and verifies persistence across reloads).

---

## Install

### Option 1: Pre-built Signed macOS App (Recommended)
Download the signed, notarized `.dmg` (Apple Silicon & Intel) with `ykman` bundled and auto-updates included to support ongoing development. *(Release link coming soon.)*

### Option 2: Build from Source (Free)

**Prerequisites:** Node.js 20+, Rust toolchain, and Python 3 (for bundling `ykman`).

```bash
git clone https://github.com/Hrushi20/yubi-key.git
cd yubi-key
npm install

# Run in browser with Multi-Model Simulator (no YubiKey required)
npm run dev

# Run native Tauri desktop / menu bar app (requires system `ykman` for live hardware)
npm run tauri dev
```

### Build a Standalone `.dmg` with Bundled `ykman`
End users won't need `ykman` or Homebrew installed:

```bash
# 1. Package standalone ykman sidecar binary for your architecture
./scripts/bundle-ykman.sh

# 2. Build the Tauri release bundle with the sidecar included
npm run tauri:build:bundled
```

---

## Testing

```bash
# Run full Playwright E2E + CLI test-server integration suite
npm run test:e2e

# Test against a REAL physical YubiKey plugged into your Mac/Linux machine
YK_TEST_MODE=real node tests/test-server/server.mjs
# Then open: http://localhost:1420/?testServer=http://127.0.0.1:4120
```

---

## Architecture

```text
src/
  App.tsx                        # Menu bar preview stage (browser) & Tauri root
  components/
    ControlCenterPopover.tsx     # Main popover composer
    ActionTiles.tsx              # 2x2 instant Control Center action tiles
    TraysSection.tsx             # Collapsible 2FA, Passkeys & Backup Diff trays
    YubiKeyIllustration.tsx      # Hardware SVG silhouettes
    MiniRing.tsx                 # Capacity ring gauge
  lib/yubikey.ts                 # Pluggable adapter (Tauri / Test-Server / Simulator)
  data/mockKeys.ts               # Multi-model simulator fixtures
  types/yubikey.ts               # Shared TypeScript models
src-tauri/
  src/
    lib.rs                       # Tauri setup, window-vibrancy, tray & commands
    ykman/
      mod.rs                     # Sidecar/CLI resolver & hardware scan facade
      parsers.rs                 # Pure stdout parsers + unit tests
      types.rs                   # Serializable structs matching TS models
  tauri.sidecar.conf.json        # Release merge config for bundled ykman sidecar
scripts/
  bundle-ykman.sh                # Packages standalone ykman sidecar binary
tests/
  yubikey.spec.ts                # UI & Simulator E2E tests
  test-server-integration.spec.ts# Real subprocess CLI integration tests
  test-server/                   # Test-only HTTP bridge & fake-ykman CLI
```

---

## Contributing

Contributions, bug reports, and real `ykman` output samples from different YubiKey models (5C NFC, Nano, Bio, 5Ci, Security Key) are very welcome!
1. Fork the repository and create a feature branch.
2. Run `npm run build` and `npm run test:e2e` before opening a pull request.

---

## License & Attribution

* Licensed under the **GNU General Public License v3.0 (GPL-3.0)** — free to inspect, modify, and build from source. Pre-built signed macOS releases fund ongoing maintenance and new features.
* Bundles / integrates with Yubico's open-source [`yubikey-manager`](https://github.com/Yubico/yubikey-manager) (`ykman`), licensed under BSD-2-Clause.
* *YubiKey* is a registered trademark of Yubico AB. This project is an independent open-source community tool and is not affiliated with or endorsed by Yubico.

---

## Support

If YubiKey Visualizer makes your day easier, you can support ongoing development:

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/hrushikeshm?status=1)
