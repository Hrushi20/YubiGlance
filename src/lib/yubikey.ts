import { invoke } from "@tauri-apps/api/core";
import type { BackupDiffResult, YubiKeyDevice } from "../types/yubikey";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function scanRealYubiKey(
  fidoPin?: string,
): Promise<YubiKeyDevice | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<YubiKeyDevice | null>("scan_yubikey", {
      fidoPin: fidoPin ?? null,
    });
  } catch {
    return null;
  }
}

export async function toggleRealOtpInterface(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) return enabled;
  try {
    return await invoke<boolean>("toggle_otp_interface", { enabled });
  } catch {
    return enabled;
  }
}

export async function deleteRealPasskey(
  credentialId: string,
  fidoPin: string,
): Promise<boolean> {
  if (!isTauriRuntime()) return true;
  try {
    return await invoke<boolean>("delete_passkey", { credentialId, fidoPin });
  } catch {
    return false;
  }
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

/** Deterministic mock TOTP code rotator for Simulator Mode */
export function rotateMockCode(seedCode: string, epochStep: number): string {
  const base = parseInt(seedCode, 10) || 123456;
  const mixed = Math.abs((base * 1103515245 + epochStep * 12345) % 1000000);
  return mixed.toString().padStart(6, "0");
}
