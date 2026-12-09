#!/usr/bin/env node
/**
 * Test-only stateful fake `ykman` CLI binary.
 * Speaks the exact stdout format of Yubico's `ykman` so the test-server
 * exercises real subprocess execution, stdout parsing, and state mutation
 * during CI / build-phase testing without needing physical USB hardware.
 */
import fs from "node:fs";
import path from "node:path";

const STATE_FILE =
  process.env.FAKE_YKMAN_STATE || "/tmp/yubikey-visualizer-fake-ykman.json";

const DEFAULT_STATE = {
  model: "YubiKey 5C NFC",
  serial: "28491042",
  firmware: "5.7.1",
  formFactor: "Keychain (USB-C)",
  otpUsbEnabled: true,
  fidoPin: "123456",
  fidoMax: 100,
  oathAccounts: [
    { label: "GitHub:dev@acme.io", code: "482910", touch: false },
    { label: "AWS Root:prod-admin", code: "739204", touch: true },
    { label: "Cloudflare:ops@acme.io", code: "195847", touch: false },
  ],
  passkeys: [
    { rpId: "github.com", user: "indiebuilder", id: "cred_gh_01" },
    { rpId: "stripe.com", user: "founder@acme.io", id: "cred_st_02" },
    { rpId: "aws.amazon.com", user: "prod-root", id: "cred_aws_03" },
  ],
};

function loadState() {
  if (!fs.existsSync(STATE_FILE)) {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(DEFAULT_STATE, null, 2));
    return structuredClone(DEFAULT_STATE);
  }
  return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
}

function saveState(state) {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

const rawArgs = process.argv.slice(2);
const state = loadState();

// Support `ykman --device <SERIAL> ...` device targeting (eliminates TOCTOU races)
let args = rawArgs;
if (args[0] === "--device") {
  const requestedSerial = args[1];
  if (requestedSerial !== state.serial) {
    console.error(`Error: Failed to connect to YubiKey with serial ${requestedSerial}`);
    process.exit(1);
  }
  args = args.slice(2);
}

if (args[0] === "--reset") {
  saveState(structuredClone(DEFAULT_STATE));
  process.exit(0);
}

if (args[0] === "info") {
  const usb = [state.otpUsbEnabled ? "OTP" : null, "FIDO", "CCID"]
    .filter(Boolean)
    .join(", ");
  console.log(`Device type: ${state.model}`);
  console.log(`Serial number: ${state.serial}`);
  console.log(`Firmware version: ${state.firmware}`);
  console.log(`Form factor: ${state.formFactor}`);
  console.log(`Enabled USB interfaces: ${usb}`);
  console.log(`NFC transport is enabled`);
  process.exit(0);
}

if (args[0] === "oath" && args[1] === "accounts" && args[2] === "list") {
  const showPeriod = args.includes("--period");
  const showType = args.includes("--oath-type");
  for (const acc of state.oathAccounts) {
    const parts = [acc.label];
    if (showType) parts.push(acc.oathType || "TOTP");
    if (showPeriod && (acc.oathType || "TOTP") === "TOTP") {
      parts.push(String(acc.period || 30));
    }
    console.log(parts.join("  "));
  }
  process.exit(0);
}

if (args[0] === "oath" && args[1] === "accounts" && args[2] === "code") {
  const filter = args[3];
  for (const acc of state.oathAccounts) {
    if (filter && acc.label !== filter) continue;
    if (acc.touch && !filter) {
      console.log(`${acc.label}      [Requires Touch]`);
    } else {
      console.log(`${acc.label}      ${acc.code}`);
    }
  }
  process.exit(0);
}

if (args[0] === "fido" && args[1] === "info") {
  const remaining = Math.max(0, state.fidoMax - state.passkeys.length);
  console.log("PIN is set, with 8 tries left.");
  console.log(`Remaining discoverable credentials: ${remaining}`);
  process.exit(0);
}

function readPinArg(argv) {
  if (argv.includes("--pin-stdin")) {
    return fs.readFileSync(0, "utf8").split(/\r?\n/)[0] || "";
  }
  const pinIdx = argv.indexOf("--pin");
  return pinIdx >= 0 ? argv[pinIdx + 1] : "";
}

if (args[0] === "fido" && args[1] === "credentials" && args[2] === "list") {
  const pin = readPinArg(args);
  if (pin !== state.fidoPin) {
    console.error("Error: Invalid PIN");
    process.exit(1);
  }
  if (args.includes("--csv")) {
    console.log("credential_id,rp_id,user_name,user_display_name,user_id");
    for (const pk of state.passkeys) {
      console.log(`${pk.id},${pk.rpId},${pk.user},${pk.user},0102`);
    }
  } else {
    for (const pk of state.passkeys) {
      console.log(`${pk.id}  ${pk.rpId}  ${pk.user}`);
    }
  }
  process.exit(0);
}

if (args[0] === "fido" && args[1] === "credentials" && args[2] === "delete") {
  const credId = args[3];
  const pin = readPinArg(args);
  if (pin !== state.fidoPin) {
    console.error("Error: Invalid PIN");
    process.exit(1);
  }
  state.passkeys = state.passkeys.filter((p) => p.id !== credId);
  saveState(state);
  process.exit(0);
}

if (args[0] === "piv" && args[1] === "info") {
  console.log("Slot 9A (AUTHENTICATION):");
  console.log("  Private key type: ECCP256");
  console.log("  Public key type: ECCP256");
  console.log("  Subject DN: CN=MacBook-Pro-SSH");
  console.log("  Not after: 2026-12-23T00:00:00+00:00");
  process.exit(0);
}

if (args[0] === "otp" && args[1] === "info") {
  console.log("Slot 1: programmed");
  console.log("Slot 2: empty");
  process.exit(0);
}

if (args[0] === "config" && args[1] === "usb") {
  if (args.includes("--disable") && args.includes("OTP")) {
    state.otpUsbEnabled = false;
    saveState(state);
    process.exit(0);
  }
  if (args.includes("--enable") && args.includes("OTP")) {
    state.otpUsbEnabled = true;
    saveState(state);
    process.exit(0);
  }
}

console.error(`Unsupported fake-ykman args: ${args.join(" ")}`);
process.exit(1);
