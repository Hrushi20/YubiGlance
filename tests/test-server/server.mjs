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

function runYkmanResult(args, stdinInput) {
  const opts = {
    encoding: "utf8",
    ...(stdinInput !== undefined ? { input: `${stdinInput}\n` } : {}),
  };
  try {
    const stdout =
      MODE === "real"
        ? execFileSync("ykman", args, opts)
        : execFileSync(process.execPath, [FAKE_BIN, ...args], opts);
    return { ok: true, stdout, stderr: "" };
  } catch (err) {
    const stderr = err && err.stderr ? String(err.stderr).trim() : "";
    return { ok: false, stdout: "", stderr };
  }
}

function runYkman(args, stdinInput) {
  const res = runYkmanResult(args, stdinInput);
  return res.ok ? res.stdout : null;
}

function classifyFidoError(stderr) {
  const lower = (stderr || "").toLowerCase();
  if (lower.includes("pin") && lower.includes("blocked")) {
    return "FIDO2 PIN is blocked";
  }
  if (
    lower.includes("pin") &&
    (lower.includes("invalid") ||
      lower.includes("incorrect") ||
      lower.includes("wrong") ||
      lower.includes("tries"))
  ) {
    return "Invalid FIDO2 PIN";
  }
  if (lower.includes("failed to connect") || lower.includes("no yubikey")) {
    return "YubiKey disconnected";
  }
  return "Unable to read passkeys from YubiKey";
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
    .map((line, idx) => {
      let label = line;
      let period = 30;
      let isHotp = false;

      const periodMatch = label.match(/^(.*?)\s+(\d{2,3})$/);
      if (periodMatch) {
        const p = Number(periodMatch[2]);
        if (p >= 10 && p <= 300) {
          label = periodMatch[1].trim();
          period = p;
        }
      }
      const typeMatch = label.match(/^(.*?)\s+(TOTP|HOTP)$/i);
      if (typeMatch) {
        label = typeMatch[1].trim();
        isHotp = typeMatch[2].toUpperCase() === "HOTP";
      }
      const [issuer, account = ""] = label.split(":");
      return {
        id: `oath-${idx + 1}`,
        issuer: issuer.trim(),
        account: account.trim(),
        code: "",
        period,
        requiresTouch: isHotp,
      };
    });
}

function parseOath(output) {
  const list = [];
  output.split("\n").forEach((line, idx) => {
    const t = line.trim();
    if (!t) return;
    const touchMarker = [
      "[Requires Touch]",
      "[Touch Credential]",
      "[HOTP Credential]",
    ].find((m) => t.endsWith(m));
    const requiresTouch = Boolean(touchMarker);
    let label = t;
    let code = "000000";
    if (touchMarker) {
      label = t.slice(0, -touchMarker.length).trim();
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
    if (l.startsWith("pin is ") || l.startsWith("pin:") || l.startsWith("fido pin:")) {
      pinSet = l.includes("set") && !l.includes("not set");
    }
    if (l.includes("remaining") && l.includes("credential")) {
      const m = l.match(/(\d+)/);
      if (m) remaining = Number(m[1]);
    }
  }
  return { pinSet, remaining };
}

function splitCsvLine(line) {
  const cols = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cols.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cols.push(cur);
  return cols;
}

function parsePasskeys(output) {
  const lines = output
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const headers = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const idIdx = headers.indexOf("credential_id");
  const rpIdx = headers.indexOf("rp_id");
  const userIdx = headers.indexOf("user_name");
  if (idIdx < 0 || rpIdx < 0 || userIdx < 0) return [];

  return lines
    .slice(1)
    .map((line) => {
      const cols = splitCsvLine(line);
      const id = (cols[idIdx] || "").trim();
      const rpId = (cols[rpIdx] || "").trim();
      const userName = (cols[userIdx] || "").trim();
      return id && rpId ? { id, rpId, userName } : null;
    })
    .filter(Boolean);
}

function parsePiv(output) {
  const slots = [];
  let cur = null;
  for (const line of output.split("\n")) {
    const t = line.trim();
    if (t.startsWith("Slot ")) {
      if (cur) slots.push(cur);
      const rest = t.slice(5);
      const slotCode = rest.split(/[\s:]/)[0].toLowerCase();
      if (["9a", "9c", "9d", "9e"].includes(slotCode)) {
        cur = {
          slot: slotCode,
          label: rest.slice(slotCode.length).replace(/[():]/g, "").trim(),
          subject: "",
          algorithm: "ECCP256",
          expiresAt: "",
          daysUntilExpiry: 14,
        };
      } else {
        cur = null;
      }
    } else if (cur) {
      if (t.startsWith("Private key type:")) cur.algorithm = t.slice(17).trim();
      else if (t.startsWith("Public key type:")) cur.algorithm = t.slice(16).trim();
      else if (t.startsWith("Algorithm:")) cur.algorithm = t.slice(10).trim();
      if (t.startsWith("Subject DN:")) cur.subject = t.slice(11).trim();
      if (t.startsWith("Not after:")) {
        cur.expiresAt = t.slice(10).trim();
        const ms = Date.parse(cur.expiresAt);
        if (!Number.isNaN(ms)) {
          cur.daysUntilExpiry = Math.round((ms - Date.now()) / 86400000);
        }
      }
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
  let oathAccounts = [];
  let oathPasswordRequired = false;
  if (has("OATH")) {
    const rawOath = runYkman([
      "--device",
      info.serial,
      "oath",
      "accounts",
      "list",
      "--oath-type",
      "--period",
      "--show-hidden",
    ]);
    if (rawOath === null) {
      oathPasswordRequired = true;
    } else {
      oathAccounts = parseOathList(rawOath);
    }
  }
  const fidoInfo = has("FIDO2")
    ? parseFidoInfo(runYkman(["fido", "info"]) || "")
    : { pinSet: false, remaining: null };
  let passkeys = [];
  let fidoPinError = null;
  if (has("FIDO2") && pin && expectedSerial && expectedSerial === info.serial) {
    const res =
      MODE === "real"
        ? runYkmanResult([
            "--device",
            expectedSerial,
            "fido",
            "credentials",
            "list",
            "--csv",
            "--pin",
            pin,
          ])
        : runYkmanResult(
            [
              "--device",
              expectedSerial,
              "fido",
              "credentials",
              "list",
              "--csv",
              "--pin-stdin",
            ],
            pin,
          );
    if (!res.ok) {
      fidoPinError = classifyFidoError(res.stderr);
    } else {
      passkeys = parsePasskeys(res.stdout);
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
    oathPasswordRequired,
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
    const { enabled, expectedSerial } = await readJsonBody(req);
    const flag = enabled ? "--enable" : "--disable";
    const args = expectedSerial
      ? ["--device", expectedSerial, "config", "usb", flag, "OTP", "--force"]
      : ["config", "usb", flag, "OTP", "--force"];
    const ok = runYkman(args) !== null;
    return send(200, { ok, enabled });
  }

  if (url.pathname === "/api/delete-passkey" && req.method === "POST") {
    const { credentialId, fidoPin, expectedSerial } = await readJsonBody(req);
    if (!expectedSerial) {
      return send(200, { ok: false });
    }
    const ok =
      (MODE === "real"
        ? runYkman([
            "--device",
            expectedSerial,
            "fido",
            "credentials",
            "delete",
            credentialId,
            "--pin",
            fidoPin || "",
            "--force",
          ])
        : runYkman(
            [
              "--device",
              expectedSerial,
              "fido",
              "credentials",
              "delete",
              credentialId,
              "--pin-stdin",
              "--force",
            ],
            fidoPin || "",
          )) !== null;
    return send(200, { ok });
  }

  if (url.pathname === "/api/oath-codes" && req.method === "POST") {
    const { expectedSerial } = await readJsonBody(req);
    const args = expectedSerial
      ? ["--device", expectedSerial, "oath", "accounts", "code"]
      : ["oath", "accounts", "code"];
    const out = runYkman(args) || "";
    return send(200, { accounts: parseOath(out) });
  }

  if (url.pathname === "/api/oath-touch" && req.method === "POST") {
    const { label, expectedSerial } = await readJsonBody(req);
    const args = expectedSerial
      ? ["--device", expectedSerial, "oath", "accounts", "code", label]
      : ["oath", "accounts", "code", label];
    const out = runYkman(args) || "";
    const parsed = parseOath(out);
    return send(200, { code: parsed[0]?.code || null });
  }

  send(404, { error: "Not found" });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[yubikey-test-server] listening on http://127.0.0.1:${PORT} (mode=${MODE})`);
});
