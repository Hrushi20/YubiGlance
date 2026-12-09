# Contributing to YubiKey Visualizer

Thanks for helping make YubiKeys easier to use on macOS! Every bug report, real `ykman` output fixture, and PR is appreciated.

## Quick Local Setup (No YubiKey Needed)

```bash
git clone https://github.com/Hrushi20/yubi-key.git
cd yubi-key
npm install
npm run dev
```

Open `http://localhost:1420` to preview the macOS menu bar UI with the built-in **Multi-Model Simulator**.

## Running Tests

```bash
# TypeScript + production bundle check
npm run build

# Full Playwright E2E + CLI test-server integration suite
npm run test:e2e

# Rust parser unit tests (on macOS or Linux with Tauri system deps)
cd src-tauri && cargo test
```

## High-Impact Ways to Contribute

1. **Share Real `ykman` Output Fixtures:** If you own a YubiKey 5Ci, Bio, 5A, Nano, or Security Key, open a `hardware-model` issue with redacted `ykman info` / `ykman piv info` output so we can add parser unit tests for your model.
2. **Pick a `good first issue`:** Check the [Issues](https://github.com/Hrushi20/yubi-key/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) tab for small, well-scoped tasks.
3. **Security Hardening:** This app is strictly 100% offline and never passes PINs in URLs or OS process arguments (`argv`). Please keep PRs aligned with these invariants.

## Pull Request Checklist

- [ ] Keep files small and single-responsibility.
- [ ] Run `npm run build` and `npm run test:e2e` with all tests passing.
- [ ] Update `README.md` if you add or change user-facing behavior.
