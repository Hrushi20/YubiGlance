#!/usr/bin/env node
/**
 * Test-only HTTP bridge server that actually invokes `ykman` (either the real
 * hardware `ykman` binary when YK_TEST_MODE=real, or `fake-ykman.mjs` by
 * default for CI/build-phase testing).
 */
import http from "node:http";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.YK_TEST_PORT || 4120);
const MODE = process.env.YK_TEST_MODE || "fake-ykman";
const FAKE_BIN = path.join(__dirname, "fake-ykman.mjs");

function runYkman(args, stdinInput) {
  const opts = {
    encoding: "utf8",
    ...(stdinInput !== undefined ? { input: `${stdinInput}\n` } : {}),
  };
  try {
    if (MODE === "real") {
      return execFileSync("ykman", args, opts);
    }
    return execFileSync(process.execPath, [FAKE_BIN, ...args], opts);
  } catch {
    return null;
  }
}

function parseInfo(output) {
  let model = "";
  let serial = "";
  let firmware = "";
  let formFactor = "usb-c-keychain";
  let otpUsbEnabled = false;
  let hasNfc = false;
  const enabledInterfaces = [];

  for (const line of output.split("\n")) {
    const t = line.trim();
    if (t.startsWith("Device type:")) model = t.slice(12).trim();
    else if (t.startsWith("Serial number:")) serial = t.slice(14).trim();
    else if (t.startsWith("Firmware version:")) firmware = t.slice(17).trim();
    else if (t.startsWith("Form factor:")) {
      const lower = t.toLowerCase();
      if (lower.includes("nano")) formFactor = "usb-c-nano";
      else if (lower.includes("bio")) formFactor = "usb-a-bio";
    } else if (t.startsWith("Enabled USB interfaces:")) {
      const v = t.slice(23);
      if (v.includes("FIDO")) enabledInterfaces.push("FIDO2");
      if (v.includes("CCID")) enabledInterfaces.push("OATH", "PIV", "OpenPGP");
      if (v.includes("OTP")) {
        enabledInterfaces.push("OTP");
        otpUsbEnabled = true;
      }
    } else if (t.startsWith("NFC transport is enabled")) {
      hasNfc = true;
    }
  }

  if (!model) return null;
  const [major = 5, minor = 0] = firmware.split(".").map(Number);
  const is57Plus = major > 5 || (major === 5 && minor >= 7);

  return {
    model,
    serial,
    firmware,
    formFactor,
    otpUsbEnabled,
    transports: hasNfc ? ["USB-C", "NFC"] : ["USB-C"],
    enabledInterfaces,
    fidoMax: is57Plus ? 100 : 25,
    oathMax: is57Plus ? 64 : 32,
  };
}

function parseOathList(output) {
  return output
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((label, idx) => {
      const [issuer, account = ""] = label.split(":");
      return {
        id: `oath-${idx + 1}`,
        issuer: issuer.trim(),
        account: account.trim(),
        code: "",
        period: 30,
        requiresTouch: false,
      };
    });
}

function parseOath(output) {
  const list = [];
  output.split("\n").forEach((line, idx) => {
    const t = line.trim();
    if (!t) return;
    const requiresTouch = t.endsWith("[Touch Credential]");
    let label = t;
    let code = "000000";
    if (requiresTouch) {
      label = t.replace("[Touch Credential]", "").trim();
    } else {
      const m = t.match(/^(.*?)\s+(\d{6,8})$/);
      if (!m) return;
      label = m[1].trim();
      code = m[2];
    }
    const [issuer, account = ""] = label.split(":");
    list.push({
      id: `oath-${idx + 1}`,
      issuer: issuer.trim(),
      account: account.trim(),
      code,
      period: 30,
      requiresTouch,
    });
  });
  return list;
}

function parseFidoInfo(output) {
  let pinSet = false;
  let remaining = null;
  for (const line of output.split("\n")) {
    const l = line.trim().toLowerCase();
    if (l.startsWith("pin:")) pinSet = l.includes("set") && !l.includes("not set");
    if (l.includes("remaining") && l.includes("credential")) {
      const m = l.match(/(\d+)/);
      if (m) remaining = Number(m[1]);
    }
  }
  return { pinSet, remaining };
}

function parsePasskeys(output) {
  return output
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line, idx) => {
      const [rpId, userName = "", id = `pk-${idx + 1}`] = line.split(/\s+/);
      return { id, rpId, userName };
    });
}

function parsePiv(output) {
  const slots = [];
  let cur = null;
  for (const line of output.split("\n")) {
    const t = line.trim();
    if (t.startsWith("Slot ")) {
      if (cur) slots.push(cur);
      const [slotCode, label = ""] = t.slice(5).split(":");
      cur = {
        slot: slotCode.trim().toLowerCase(),
        label: label.trim(),
        subject: "",
        algorithm: "ECCP256",
        expiresAt: "",
        daysUntilExpiry: 14,
      };
    } else if (cur) {
      if (t.startsWith("Algorithm:")) cur.algorithm = t.slice(10).trim();
      if (t.startsWith("Subject DN:")) cur.subject = t.slice(11).trim();
      if (t.startsWith("Not after:")) cur.expiresAt = t.slice(10).trim();
    }
  }
  if (cur) slots.push(cur);
  return slots;
}

function parseOtp(output) {
  const slots = [];
  for (const line of output.split("\n")) {
    const t = line.trim();
    if (t.startsWith("Slot 1:")) {
      const configured = t.toLowerCase().includes("programmed");
      slots.push({
        slot: 1,
        trigger: "Short Touch",
        configured,
        typeLabel: configured ? "Programmed" : "Empty",
      });
    } else if (t.startsWith("Slot 2:")) {
      const configured = t.toLowerCase().includes("programmed");
      slots.push({
        slot: 2,
        trigger: "Long Touch",
        configured,
        typeLabel: configured ? "Programmed" : "Empty",
      });
    }
  }
  return slots;
}

function scanDevice(pin, expectedSerial) {
  const infoRaw = runYkman(["info"]);
  if (!infoRaw) return null;
  const info = parseInfo(infoRaw);
  if (!info) return null;

  const has = (p) => info.enabledInterfaces.includes(p);
  // Scan lists OATH account labels only — live 6-digit codes are fetched on demand via /api/oath-codes
  const oathAccounts = has("OATH")
    ? parseOathList(runYkman(["oath", "accounts", "list"]) || "")
    : [];
  const fidoInfo = has("FIDO2")
    ? parseFidoInfo(runYkman(["fido", "info"]) || "")
    : { pinSet: false, remaining: null };
  let passkeys = [];
  let fidoPinError = null;
  if (has("FIDO2") && pin && expectedSerial && expectedSerial === info.serial) {
    const rawCreds =
      MODE === "real"
        ? runYkman(["fido", "credentials", "list", "--pin", pin])
        : runYkman(["fido", "credentials", "list", "--pin-stdin"], pin);
    if (rawCreds === null) {
      fidoPinError = "Invalid FIDO2 PIN";
    } else {
      passkeys = parsePasskeys(rawCreds);
    }
  }
  const pivSlots = has("PIV") ? parsePiv(runYkman(["piv", "info"]) || "") : [];
  const otpSlots = parseOtp(runYkman(["otp", "info"]) || "");

  const fidoUsed =
    passkeys.length > 0
      ? passkeys.length
      : fidoInfo.remaining !== null
        ? Math.max(0, info.fidoMax - fidoInfo.remaining)
        : 0;

  return {
    id: `yk-${info.serial}`,
    nickname: info.model.replace("YubiKey ", ""),
    role: "Primary",
    model: info.model,
    formFactor: info.formFactor,
    serial: info.serial,
    firmware: info.firmware,
    connected: true,
    lastSeen: "Just now",
    transports: info.transports,
    enabledInterfaces: info.enabledInterfaces,
    otpUsbEnabled: info.otpUsbEnabled,
    fidoPinSet: fidoInfo.pinSet,
    fidoPinError,
    capacities: {
      fido2: { used: fidoUsed, max: info.fidoMax, supported: has("FIDO2") },
      oath: { used: oathAccounts.length, max: info.oathMax, supported: has("OATH") },
      piv: { used: pivSlots.length, max: 4, supported: has("PIV") },
      openpgp: { active: has("OpenPGP"), supported: has("OpenPGP") },
    },
    oathAccounts,
    passkeys,
    pivSlots,
    otpSlots,
  };
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

const ALLOWED_ORIGINS = new Set([
  "http://127.0.0.1:1420",
  "http://localhost:1420",
]);

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    res.writeHead(403, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Forbidden origin" }));
    return;
  }
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  const send = (status, body) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };

  if (url.pathname === "/api/health") {
    return send(200, { ok: true, mode: MODE });
  }

  if (url.pathname === "/api/reset" && req.method === "POST") {
    if (MODE !== "real") runYkman(["--reset"]);
    return send(200, { ok: true });
  }

  if (url.pathname === "/api/scan" && req.method === "POST") {
    const { fidoPin, expectedSerial } = await readJsonBody(req);
    return send(200, {
      device: scanDevice(fidoPin || undefined, expectedSerial || undefined),
    });
  }

  if (url.pathname === "/api/toggle-otp" && req.method === "POST") {
    const { enabled } = await readJsonBody(req);
    const flag = enabled ? "--enable" : "--disable";
    const ok = runYkman(["config", "usb", flag, "OTP", "--force"]) !== null;
    return send(200, { ok, enabled });
  }

  if (url.pathname === "/api/delete-passkey" && req.method === "POST") {
    const { credentialId, fidoPin, expectedSerial } = await readJsonBody(req);
    const infoRaw = runYkman(["info"]);
    const info = infoRaw ? parseInfo(infoRaw) : null;
    if (!info || !expectedSerial || info.serial !== expectedSerial) {
      return send(200, { ok: false });
    }
    const ok =
      (MODE === "real"
        ? runYkman([
            "fido",
            "credentials",
            "delete",
            credentialId,
            "--pin",
            fidoPin || "",
            "--force",
          ])
        : runYkman(
            ["fido", "credentials", "delete", credentialId, "--pin-stdin", "--force"],
            fidoPin || "",
          )) !== null;
    return send(200, { ok });
  }

  if (url.pathname === "/api/oath-codes" && req.method === "POST") {
    const out = runYkman(["oath", "accounts", "code"]) || "";
    return send(200, { accounts: parseOath(out) });
  }

  if (url.pathname === "/api/oath-touch" && req.method === "POST") {
    const { label } = await readJsonBody(req);
    const out = runYkman(["oath", "accounts", "code", label]) || "";
    const parsed = parseOath(out);
    return send(200, { code: parsed[0]?.code || null });
  }

  send(404, { error: "Not found" });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[yubikey-test-server] listening on http://127.0.0.1:${PORT} (mode=${MODE})`);
});
