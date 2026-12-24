import { useEffect, useState } from "react";
import { Check, Copy, Moon, Power, Sun, Usb } from "lucide-react";
import type { BackupDiffResult, OathAccount, YubiKeyDevice } from "../types/yubikey";
import { copyToClipboard, rotateMockCode } from "../lib/yubikey";
import { YubiKeyIllustration } from "./YubiKeyIllustration";
import { MiniRing } from "./MiniRing";
import { ActionTiles } from "./ActionTiles";
import { TraysSection, type TrayId } from "./TraysSection";

interface Props {
  device: YubiKeyDevice | null;
  vaultDevices: YubiKeyDevice[];
  backupDiff: BackupDiffResult | null;
  isSimulator: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onQuit?: () => void;
  onToggleOtpGuard: (otpUsbEnabled: boolean) => void;
  otpUpdating?: boolean;
  onUnlockFidoPin?: (pin?: string) => Promise<string | null>;
  onLockFidoPin?: () => void;
  onFetchOathCodes?: () => Promise<OathAccount[] | null>;
  onRequestTouchCode?: (id: string, label: string) => Promise<string | null>;
  onDeletePasskey: (passkeyId: string) => void;
}

export function ControlCenterPopover({
  device,
  vaultDevices,
  backupDiff,
  isSimulator,
  theme,
  onToggleTheme,
  onQuit,
  onToggleOtpGuard,
  otpUpdating = false,
  onUnlockFidoPin,
  onLockFidoPin,
  onFetchOathCodes,
  onRequestTouchCode,
  onDeletePasskey,
}: Props) {
  const [openTray, setOpenTray] = useState<TrayId>("codes");
  const [pinUnlocked, setPinUnlocked] = useState(isSimulator);
  const [pinError, setPinError] = useState<string | null>(null);
  const [liveOathState, setLiveOathState] = useState<{
    serial: string;
    accounts: OathAccount[];
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedSerial, setCopiedSerial] = useState(false);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  // Reset PIN unlocked state & errors whenever the physical key disconnects or swaps
  useEffect(() => {
    if (!isSimulator) {
      setPinUnlocked(false);
      setPinError(null);
    }
  }, [isSimulator, device?.serial]);

  // Auto-switch away from 2FA tray when a FIDO-only key (Bio / Security Key) is connected
  useEffect(() => {
    if (device && !device.capacities.oath.supported && openTray === "codes") {
      setOpenTray("passkeys");
    }
  }, [device, openTray]);

  // Compute per-account TOTP refresh key across all distinct periods (e.g. 15s, 30s, 60s)
  const periods = Array.from(
    new Set((device?.oathAccounts ?? []).map((a) => a.period || 30)),
  ).sort((a, b) => a - b);
  const minPeriod = periods[0] ?? 30;
  const periodRefreshKey = periods
    .map((p) => `${p}:${Math.floor(nowSec / p)}`)
    .join("|");
  const epochStep = Math.floor(nowSec / minPeriod);
  const secondsLeft = minPeriod - (nowSec % minPeriod);

  // Fetch transient live 6-digit OATH codes ONLY when the 2FA tray is open,
  // clear immediately on key swap/close, and bind results to the exact serial
  // so old codes can never flash on a newly inserted key.
  useEffect(() => {
    const activeSerial = device?.serial;
    setLiveOathState(null);
    if (
      isSimulator ||
      !activeSerial ||
      !device?.capacities.oath.supported ||
      openTray !== "codes"
    ) {
      return;
    }
    let cancelled = false;
    onFetchOathCodes?.().then((accounts) => {
      if (!cancelled && accounts) {
        setLiveOathState({ serial: activeSerial, accounts });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    isSimulator,
    device?.serial,
    device?.capacities.oath.supported,
    openTray,
    periodRefreshKey,
    onFetchOathCodes,
  ]);

  // Merge live codes onto scanned inventory so HOTP & hidden accounts are never dropped
  const effectiveDevice =
    device && liveOathState && liveOathState.serial === device.serial
      ? {
          ...device,
          oathAccounts: device.oathAccounts.map((meta) => {
            const live = liveOathState.accounts.find(
              (l) => l.issuer === meta.issuer && l.account === meta.account,
            );
            if (!live) return meta;
            return {
              ...meta,
              code: live.code,
              requiresTouch: meta.requiresTouch || live.requiresTouch,
            };
          }),
        }
      : device;

  const toggleTray = (tray: TrayId) =>
    setOpenTray((prev) => (prev === tray ? null : tray));

  const copyCode = async (id: string, code: string) => {
    const ok = await copyToClipboard(code);
    if (!ok) return;
    setCopiedId(id);
    setTimeout(() => setCopiedId((p) => (p === id ? null : p)), 1100);
  };

  const quickOath =
    effectiveDevice?.oathAccounts.find((a) => !a.requiresTouch) ?? null;
  const quickCode = quickOath
    ? isSimulator
      ? rotateMockCode(quickOath.code, epochStep)
      : quickOath.code || null
    : null;

  const handleCopyQuick = async () => {
    if (!quickOath) return;
    if (quickCode) {
      await copyCode("quick", quickCode);
      return;
    }
    // 2FA tray is closed: fetch ONLY this single account's code on demand
    const label = quickOath.account
      ? `${quickOath.issuer}:${quickOath.account}`
      : quickOath.issuer;
    const fetched = await onRequestTouchCode?.(quickOath.id, label);
    if (fetched) {
      await copyCode("quick", fetched);
    }
  };

  const missingCount = backupDiff
    ? backupDiff.missingPasskeys.length + backupDiff.missingOath.length
    : 0;

  return (
    <div className="flex flex-col gap-2 p-2.5">
      {/* Compact Header (draggable in native Tauri window) */}
      <div
        data-tauri-drag-region
        className="flex items-center justify-between px-1 cursor-default"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 min-w-0"
        >
          <span
            className="h-2 w-2 shrink-0 rounded-full"
            style={{
              background: device ? "var(--mac-green)" : "var(--mac-text-3)",
            }}
          />
          <span className="truncate text-[12.5px] font-semibold text-[var(--mac-text-1)]">
            {device ? device.model : "No YubiKey"}
          </span>
          {device && (
            <button
              type="button"
              onClick={async () => {
                const ok = await copyToClipboard(device.serial);
                if (!ok) return;
                setCopiedSerial(true);
                setTimeout(() => setCopiedSerial(false), 1100);
              }}
              className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums text-[var(--mac-text-3)] hover:text-[var(--mac-text-1)] transition-colors cursor-pointer"
              title="Copy serial"
            >
              <span>v{device.firmware}</span>
              {copiedSerial ? (
                <Check
                  className="h-2.5 w-2.5"
                  style={{ color: "var(--mac-green-text)" }}
                />
              ) : (
                <Copy className="h-2.5 w-2.5 opacity-60" />
              )}
            </button>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--mac-text-2)] hover:bg-[var(--mac-row-hover)] hover:text-[var(--mac-text-1)] transition-colors cursor-pointer"
            title="Appearance"
          >
            {theme === "light" ? (
              <Moon className="h-3.5 w-3.5" />
            ) : (
              <Sun className="h-3.5 w-3.5" />
            )}
          </button>
          {onQuit && (
            <button
              type="button"
              onClick={onQuit}
              className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--mac-text-2)] hover:bg-[var(--mac-red-soft)] hover:text-[var(--mac-red-text)] transition-colors cursor-pointer"
              title="Quit YubiGlance"
            >
              <Power className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Hardware Telemetry Strip + 2x2 Action Tiles */}
      {!device ? (
        <div className="mac-group flex items-center justify-between px-3.5 py-4">
          <div className="flex items-center gap-2.5">
            <Usb className="h-5 w-5 text-[var(--mac-text-3)]" />
            <span className="text-[12.5px] font-medium text-[var(--mac-text-2)]">
              Insert key or tap NFC
            </span>
          </div>
          <button
            type="button"
            onClick={() => toggleTray("diff")}
            className="rounded-full px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
            style={{ background: "var(--mac-accent)" }}
          >
            Vault
          </button>
        </div>
      ) : (
        <>
          <div className="mac-group flex items-center justify-between gap-2 px-3 py-2.5">
            <div className="scale-90 origin-left -my-2">
              <YubiKeyIllustration
                formFactor={device.formFactor}
                connected={device.connected}
              />
            </div>

            <div className="flex items-center gap-3">
              <div className="flex flex-col items-center">
                <div className="relative flex items-center justify-center">
                  <MiniRing
                    value={device.capacities.fido2.used}
                    max={device.capacities.fido2.max}
                    color="var(--mac-accent)"
                  />
                  <span className="absolute font-mono text-[8.5px] font-semibold tabular-nums text-[var(--mac-text-1)]">
                    {device.capacities.fido2.used}
                  </span>
                </div>
                <span className="mt-0.5 text-[9px] text-[var(--mac-text-3)]">
                  FIDO
                </span>
              </div>

              {device.capacities.oath.supported && (
                <div className="flex flex-col items-center">
                  <div className="relative flex items-center justify-center">
                    <MiniRing
                      value={device.capacities.oath.used}
                      max={device.capacities.oath.max}
                      color="var(--mac-green)"
                    />
                    <span className="absolute font-mono text-[8.5px] font-semibold tabular-nums text-[var(--mac-text-1)]">
                      {device.capacities.oath.used}
                    </span>
                  </div>
                  <span className="mt-0.5 text-[9px] text-[var(--mac-text-3)]">
                    2FA
                  </span>
                </div>
              )}

              {device.capacities.piv.supported && (
                <div className="flex flex-col items-center">
                  <div className="relative flex items-center justify-center">
                    <MiniRing
                      value={device.capacities.piv.used}
                      max={device.capacities.piv.max}
                      color={
                        device.pivSlots.some((s) => s.daysUntilExpiry <= 30)
                          ? "var(--mac-red)"
                          : "var(--mac-accent)"
                      }
                    />
                    <span className="absolute font-mono text-[8.5px] font-semibold tabular-nums text-[var(--mac-text-1)]">
                      {device.capacities.piv.used}
                    </span>
                  </div>
                  <span className="mt-0.5 text-[9px] text-[var(--mac-text-3)]">
                    PIV
                  </span>
                </div>
              )}
            </div>
          </div>

          <ActionTiles
            device={device}
            quickOathIssuer={quickOath?.issuer ?? null}
            quickCode={quickCode}
            copiedQuick={copiedId === "quick"}
            backupDiff={backupDiff}
            missingCount={missingCount}
            pinUnlocked={pinUnlocked}
            onToggleOtpGuard={() => onToggleOtpGuard(!device.otpUsbEnabled)}
            otpUpdating={otpUpdating}
            onCopyQuick={handleCopyQuick}
            onOpenDiff={() => toggleTray("diff")}
            onTogglePin={() => {
              if (pinUnlocked) {
                setPinUnlocked(false);
                onLockFidoPin?.();
              } else if (isSimulator) {
                setPinUnlocked(true);
              } else {
                // Real/test-server mode: open Passkeys tray so user enters actual PIN
                setOpenTray("passkeys");
              }
            }}
          />
        </>
      )}

      {/* Collapsible Trays */}
      <TraysSection
        device={effectiveDevice}
        vaultDevices={vaultDevices}
        backupDiff={backupDiff}
        isSimulator={isSimulator}
        openTray={openTray}
        onToggleTray={toggleTray}
        pinUnlocked={pinUnlocked}
        pinError={pinError}
        onUnlockPin={async (pin) => {
          setPinError(null);
          if (isSimulator) {
            setPinUnlocked(true);
            return;
          }
          const err = (await onUnlockFidoPin?.(pin)) ?? null;
          if (err) {
            setPinUnlocked(false);
            setPinError(err);
          } else {
            setPinUnlocked(true);
          }
        }}
        nowSec={nowSec}
        secondsLeft={secondsLeft}
        copiedId={copiedId}
        onCopyCode={copyCode}
        onRequestTouchCode={onRequestTouchCode}
        onDeletePasskey={onDeletePasskey}
      />
    </div>
  );
}
