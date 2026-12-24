import { invoke } from "@tauri-apps/api/core";
import type {
  BackupDiffResult,
  OathAccount,
  YubiKeyDevice,
} from "../types/yubikey";

export interface YubiKeyAdapter {
  mode: "tauri" | "test-server";
  scan(fidoPin?: string, expectedSerial?: string): Promise<YubiKeyDevice | null>;
  toggleOtp(enabled: boolean, expectedSerial: string): Promise<boolean>;
  deletePasskey(
    credentialId: string,
    fidoPin: string,
    expectedSerial: string,
  ): Promise<boolean>;
  fetchOathCodes(expectedSerial: string): Promise<OathAccount[]>;
  fetchTouchCode(label: string, expectedSerial: string): Promise<string | null>;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function setNativeWindowTheme(
  theme: "light" | "dark",
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("set_window_theme", { theme });
  } catch {
    // Ignore outside Tauri runtime
  }
}

export async function hideNativePopover(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("hide_popover");
  } catch {
    // Ignore outside Tauri runtime
  }
}

export async function quitNativeApp(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke("quit_app");
  } catch {
    // Ignore outside Tauri runtime
  }
}

export function getTestServerUrl(): string | null {
  if (typeof window === "undefined") return null;
  const param = new URLSearchParams(window.location.search).get("testServer");
  if (!param) return null;
  try {
    const parsed = new URL(param);
    // Security: restrict test-server bridge strictly to loopback
    if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function createTauriAdapter(): YubiKeyAdapter {
  return {
    mode: "tauri",
    async scan(fidoPin?: string, expectedSerial?: string) {
      try {
        return await invoke<YubiKeyDevice | null>("scan_yubikey", {
          fidoPin: fidoPin ?? null,
          expectedSerial: expectedSerial ?? null,
        });
      } catch {
        return null;
      }
    },
    async toggleOtp(enabled: boolean, expectedSerial: string) {
      try {
        return await invoke<boolean>("toggle_otp_interface", {
          enabled,
          expectedSerial,
        });
      } catch {
        return false;
      }
    },
    async deletePasskey(
      credentialId: string,
      fidoPin: string,
      expectedSerial: string,
    ) {
      try {
        return await invoke<boolean>("delete_passkey", {
          credentialId,
          fidoPin,
          expectedSerial,
        });
      } catch {
        return false;
      }
    },
    async fetchOathCodes(expectedSerial: string) {
      try {
        return await invoke<OathAccount[]>("fetch_oath_codes", {
          expectedSerial,
        });
      } catch {
        return [];
      }
    },
    async fetchTouchCode(label: string, expectedSerial: string) {
      try {
        return await invoke<string | null>("fetch_oath_touch_code", {
          label,
          expectedSerial,
        });
      } catch {
        return null;
      }
    },
  };
}

function createTestServerAdapter(baseUrl: string): YubiKeyAdapter {
  const cleanBase = baseUrl.replace(/\/$/, "");
  return {
    mode: "test-server",
    async scan(fidoPin?: string, expectedSerial?: string) {
      try {
        const res = await fetch(`${cleanBase}/api/scan`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fidoPin: fidoPin ?? null,
            expectedSerial: expectedSerial ?? null,
          }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { device: YubiKeyDevice | null };
        return data.device;
      } catch {
        return null;
      }
    },
    async toggleOtp(enabled: boolean, expectedSerial: string) {
      try {
        const res = await fetch(`${cleanBase}/api/toggle-otp`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled, expectedSerial }),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as { ok: boolean };
        return Boolean(data.ok);
      } catch {
        return false;
      }
    },
    async deletePasskey(
      credentialId: string,
      fidoPin: string,
      expectedSerial: string,
    ) {
      try {
        const res = await fetch(`${cleanBase}/api/delete-passkey`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ credentialId, fidoPin, expectedSerial }),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as { ok: boolean };
        return Boolean(data.ok);
      } catch {
        return false;
      }
    },
    async fetchOathCodes(expectedSerial: string) {
      try {
        const res = await fetch(`${cleanBase}/api/oath-codes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expectedSerial }),
        });
        if (!res.ok) return [];
        const data = (await res.json()) as { accounts: OathAccount[] };
        return data.accounts ?? [];
      } catch {
        return [];
      }
    },
    async fetchTouchCode(label: string, expectedSerial: string) {
      try {
        const res = await fetch(`${cleanBase}/api/oath-touch`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ label, expectedSerial }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { code: string | null };
        return data.code;
      } catch {
        return null;
      }
    },
  };
}

/** Returns a real hardware adapter (Tauri or Test-Server), or null for Simulator Mode. */
export function resolveHardwareAdapter(): YubiKeyAdapter | null {
  if (isTauriRuntime()) return createTauriAdapter();
  const testServerUrl = getTestServerUrl();
  if (testServerUrl) return createTestServerAdapter(testServerUrl);
  return null;
}

export function computeBackupDiff(
  primary: YubiKeyDevice,
  backup: YubiKeyDevice,
): BackupDiffResult {
  const backupPasskeySet = new Set(
    backup.passkeys.map((p) => `${p.rpId}::${p.userName}`.toLowerCase()),
  );
  const backupOathSet = new Set(
    backup.oathAccounts.map((o) => `${o.issuer}::${o.account}`.toLowerCase()),
  );

  const syncedPasskeys = primary.passkeys.filter((p) =>
    backupPasskeySet.has(`${p.rpId}::${p.userName}`.toLowerCase()),
  );
  const missingPasskeys = primary.passkeys.filter(
    (p) => !backupPasskeySet.has(`${p.rpId}::${p.userName}`.toLowerCase()),
  );

  const syncedOath = primary.oathAccounts.filter((o) =>
    backupOathSet.has(`${o.issuer}::${o.account}`.toLowerCase()),
  );
  const missingOath = primary.oathAccounts.filter(
    (o) => !backupOathSet.has(`${o.issuer}::${o.account}`.toLowerCase()),
  );

  const totalItems = primary.passkeys.length + primary.oathAccounts.length;
  const syncedItems = syncedPasskeys.length + syncedOath.length;
  const syncPercent =
    totalItems === 0 ? 100 : Math.round((syncedItems / totalItems) * 100);

  return {
    primary,
    backup,
    missingPasskeys,
    syncedPasskeys,
    missingOath,
    syncedOath,
    syncPercent,
  };
}

export function generateRecoveryMarkdown(
  devices: YubiKeyDevice[],
  diff?: BackupDiffResult,
): string {
  const lines: string[] = [
    "# YubiKey Recovery Inventory",
    `_Generated offline on ${new Date().toISOString().slice(0, 10)} — contains zero secrets._`,
    "_Note: FIDO2 passkeys are matched by site + username (each key holds its own separate credential)._",
    "",
  ];

  for (const d of devices) {
    lines.push(`## ${d.nickname} (${d.model})`);
    lines.push(`- **Serial:** \`${d.serial}\` | **Firmware:** \`${d.firmware}\``);
    lines.push(
      `- **Passkeys (${d.passkeys.length}):** ${
        d.passkeys.map((p) => p.rpId).join(", ") || "None"
      }`,
    );
    lines.push(
      `- **OATH 2FA (${d.oathAccounts.length}):** ${
        d.oathAccounts.map((o) => `${o.issuer} (${o.account})`).join(", ") || "None"
      }`,
    );
    lines.push("");
  }

  if (diff && (diff.missingPasskeys.length > 0 || diff.missingOath.length > 0)) {
    lines.push(`## Sync Gaps (${diff.primary.nickname} -> ${diff.backup.nickname})`);
    if (diff.missingPasskeys.length > 0) {
      lines.push(
        `- **Missing Passkeys:** ${diff.missingPasskeys
          .map((p) => `${p.rpId} (${p.userName})`)
          .join(", ")}`,
      );
    }
    if (diff.missingOath.length > 0) {
      lines.push(
        `- **Missing 2FA Accounts:** ${diff.missingOath
          .map((o) => `${o.issuer} (${o.account})`)
          .join(", ")}`,
      );
    }
  }

  return lines.join("\n");
}

/** Reliable clipboard copy that works in Tauri, localhost, HTTPS, AND plain HTTP (e.g. Tailscale IP). */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

/** Deterministic mock TOTP code rotator for Simulator Mode */
export function rotateMockCode(seedCode: string, epochStep: number): string {
  const base = parseInt(seedCode, 10) || 123456;
  const mixed = Math.abs((base * 1103515245 + epochStep * 12345) % 1000000);
  return mixed.toString().padStart(6, "0");
}
