<div align="center">

<img src="public/icon.png" alt="YubiGlance Icon" width="84" height="84" />

# YubiGlance

**Your YubiKey at a glance—right from your macOS menu bar.**

[![CI](https://github.com/Hrushi20/yubiglance/actions/workflows/ci.yml/badge.svg)](https://github.com/Hrushi20/yubiglance/actions/workflows/ci.yml)
[![macOS](https://img.shields.io/badge/macOS-Menu%20Bar-000000?style=flat-square&logo=apple&logoColor=white)](https://github.com/Hrushi20/yubiglance)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://v2.tauri.app)
[![Rust](https://img.shields.io/badge/Rust-000000?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org)
[![100% Offline](https://img.shields.io/badge/Privacy-100%25%20Offline-28CD41?style=flat-square)](https://github.com/Hrushi20/yubiglance#security--reliability)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-007AFF?style=flat-square)](https://github.com/Hrushi20/yubiglance#license--attribution)
[![GitHub stars](https://img.shields.io/github/stars/Hrushi20/yubiglance?style=flat-square&logo=github&color=181717)](https://github.com/Hrushi20/yubiglance/stargazers)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-FFDD00?style=flat-square&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/hrushikeshm?status=1)

</div>

YubiKeys are the gold standard for hardware security, but managing them shouldn't require memorizing terminal commands or opening heavy desktop apps. **YubiGlance** is a lightweight, open-source macOS menu bar utility built with **Tauri v2** and native **`window-vibrancy`** that lets you see what's on your key, copy 2FA codes, guard against accidental touches, and keep your backup keys in sync in one click.

---

## Project Goal

Hardware security only works when it's easy enough to use every day. The goal of this project is to make YubiKeys **visual, calm, and frictionless** for everyday Mac users and developers:
* **Glanceable:** Know your Passkey (FIDO2), 2FA (OATH), and PIV certificate capacity in half a second from the menu bar.
* **Actionable:** Toggle USB OTP Touch Guard, copy 2FA codes, and spot expiring certificates or out-of-sync backup keys without leaving your workflow.
* **Transparent:** 100% open-source and offline so you never have to blindly trust a closed binary with your security key.

---

## Features

| Feature | What it does |
| :--- | :--- |
| **Touch Guard** | 1-click mute for USB OTP so accidental Nano brushes never spam chat or code. |
| **2FA Codes (OATH)** | On-demand 6-digit TOTP codes with live 30s timer, filter, and 1-click copy. |
| **Passkeys (FIDO2)** | Track slot limits (`25` / `100`), list domains after PIN, and 2-step delete old keys. |
| **Certs (PIV)** | Shows active slots (`9a`–`9e`), algorithm, and expiry countdowns. |
| **FIDO PIN** | Lock/unlock passkey access on demand (piped via `stdin`, serial-bound per key). |
| **Backup Diff** | Offline Primary vs. Backup coverage check + Markdown recovery list export. |
| **Menu Bar UI** | Native macOS `window-vibrancy` popover (Light & Dark) with live slot telemetry. |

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
git clone https://github.com/Hrushi20/yubiglance.git
cd yubiglance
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

If YubiGlance makes your day easier, you can support ongoing development:

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/hrushikeshm?status=1)
