import {
  Check,
  GitCompareArrows,
  KeyRound,
  Loader2,
  Lock,
  Shield,
  Unlock,
} from "lucide-react";
import type { BackupDiffResult, YubiKeyDevice } from "../types/yubikey";

interface Props {
  device: YubiKeyDevice;
  quickOathIssuer: string | null;
  quickCode: string | null;
  copiedQuick: boolean;
  backupDiff: BackupDiffResult | null;
  missingCount: number;
  pinUnlocked: boolean;
  onToggleOtpGuard: () => void;
  otpUpdating?: boolean;
  onCopyQuick: () => void;
  onOpenDiff: () => void;
  onTogglePin: () => void;
}

export function ActionTiles({
  device,
  quickOathIssuer,
  quickCode,
  copiedQuick,
  backupDiff,
  missingCount,
  pinUnlocked,
  onToggleOtpGuard,
  otpUpdating = false,
  onCopyQuick,
  onOpenDiff,
  onTogglePin,
}: Props) {
  const guardOn = !device.otpUsbEnabled;

  return (
    <div className="grid grid-cols-2 gap-2">
      {/* Tile 1: Touch Guard */}
      <button
        type="button"
        onClick={onToggleOtpGuard}
        disabled={device.otpSlots.length === 0 || otpUpdating}
        className="mac-group flex items-center gap-2.5 px-2.5 py-2 text-left transition-all hover:bg-[var(--mac-card-hover)] active:scale-[0.98] disabled:opacity-60 cursor-pointer"
      >
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors"
          style={{
            background: guardOn ? "var(--mac-accent)" : "var(--mac-seg-bg)",
            color: guardOn ? "#ffffff" : "var(--mac-text-2)",
          }}
        >
          {otpUpdating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Shield className="h-3.5 w-3.5" />
          )}
        </span>
        <div className="min-w-0">
          <div className="truncate text-[11.5px] font-semibold text-[var(--mac-text-1)]">
            Touch Guard
          </div>
          <div className="text-[10px] text-[var(--mac-text-2)]">
            {device.otpSlots.length === 0
              ? "N/A"
              : otpUpdating
                ? guardOn
                  ? "Enabling…"
                  : "Disabling…"
                : guardOn
                  ? "On"
                  : "Off"}
          </div>
        </div>
      </button>

      {/* Tile 2: Instant Quick 2FA Copy */}
      <button
        type="button"
        onClick={onCopyQuick}
        disabled={!quickOathIssuer}
        className="mac-group flex items-center gap-2.5 px-2.5 py-2 text-left transition-all hover:bg-[var(--mac-card-hover)] active:scale-[0.98] disabled:opacity-45 cursor-pointer"
      >
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
          style={{
            background: copiedQuick
              ? "var(--mac-green)"
              : "var(--mac-accent-soft)",
            color: copiedQuick ? "#ffffff" : "var(--mac-accent)",
          }}
        >
          {copiedQuick ? (
            <Check className="h-3.5 w-3.5" />
          ) : (
            <KeyRound className="h-3.5 w-3.5" />
          )}
        </span>
        <div className="min-w-0">
          <div className="truncate text-[11.5px] font-semibold text-[var(--mac-text-1)]">
            {quickOathIssuer ?? "2FA"}
          </div>
          <div className="font-mono text-[10.5px] font-medium tabular-nums text-[var(--mac-text-2)]">
            {copiedQuick
              ? "Copied"
              : quickCode
                ? `${quickCode.slice(0, 3)} ${quickCode.slice(3)}`
                : quickOathIssuer
                  ? "Tap to copy"
                  : "None"}
          </div>
        </div>
      </button>

      {/* Tile 3: Backup Sync */}
      <button
        type="button"
        onClick={onOpenDiff}
        className="mac-group flex items-center gap-2.5 px-2.5 py-2 text-left transition-all hover:bg-[var(--mac-card-hover)] active:scale-[0.98] cursor-pointer"
      >
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
          style={{
            background:
              missingCount === 0
                ? "var(--mac-green-soft)"
                : "var(--mac-orange-soft)",
            color:
              missingCount === 0
                ? "var(--mac-green-text)"
                : "var(--mac-orange-text)",
          }}
        >
          <GitCompareArrows className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0">
          <div className="truncate text-[11.5px] font-semibold text-[var(--mac-text-1)]">
            Backup Sync
          </div>
          <div className="font-mono text-[10px] tabular-nums text-[var(--mac-text-2)]">
            {backupDiff ? `${backupDiff.syncPercent}%` : "—"}
            {missingCount > 0 ? ` · -${missingCount}` : ""}
          </div>
        </div>
      </button>

      {/* Tile 4: FIDO PIN */}
      <button
        type="button"
        onClick={onTogglePin}
        className="mac-group flex items-center gap-2.5 px-2.5 py-2 text-left transition-all hover:bg-[var(--mac-card-hover)] active:scale-[0.98] cursor-pointer"
      >
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
          style={{
            background: pinUnlocked ? "var(--mac-accent)" : "var(--mac-seg-bg)",
            color: pinUnlocked ? "#ffffff" : "var(--mac-text-2)",
          }}
        >
          {pinUnlocked ? (
            <Unlock className="h-3.5 w-3.5" />
          ) : (
            <Lock className="h-3.5 w-3.5" />
          )}
        </span>
        <div className="min-w-0">
          <div className="truncate text-[11.5px] font-semibold text-[var(--mac-text-1)]">
            FIDO PIN
          </div>
          <div className="text-[10px] text-[var(--mac-text-2)]">
            {pinUnlocked ? "Unlocked" : "Locked"}
          </div>
        </div>
      </button>
    </div>
  );
}
