import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Fingerprint,
  GitCompareArrows,
  KeyRound,
  Lock,
  Moon,
  Search,
  Shield,
  Sun,
  Trash2,
  Unlock,
  Usb,
  Wifi,
} from "lucide-react";
import type { BackupDiffResult, YubiKeyDevice } from "../types/yubikey";
import { generateRecoveryMarkdown, rotateMockCode } from "../lib/yubikey";
import { YubiKeyIllustration } from "./YubiKeyIllustration";

interface Props {
  device: YubiKeyDevice | null;
  vaultDevices: YubiKeyDevice[];
  backupDiff: BackupDiffResult | null;
  isSimulator: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onToggleOtpGuard: (otpUsbEnabled: boolean) => void;
  onDeletePasskey: (passkeyId: string) => void;
}

type TrayId = "codes" | "passkeys" | "diff" | null;

function MiniRing({
  value,
  max,
  color,
  size = 26,
}: {
  value: number;
  max: number;
  color: string;
  size?: number;
}) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <svg width={size} height={size} className="-rotate-90 shrink-0">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--mac-track)"
        strokeWidth="2.6"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.max(pct, value > 0 ? 0.06 : 0))}
        className="transition-all duration-300"
      />
    </svg>
  );
}

export function ControlCenterPopover({
  device,
  vaultDevices,
  backupDiff,
  isSimulator,
  theme,
  onToggleTheme,
  onToggleOtpGuard,
  onDeletePasskey,
}: Props) {
  const [openTray, setOpenTray] = useState<TrayId>("codes");
  const [pinUnlocked, setPinUnlocked] = useState(true);
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedSerial, setCopiedSerial] = useState(false);
  const [exported, setExported] = useState(false);
  const [unlockedTouchIds, setUnlockedTouchIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const id = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);

  const epochStep = Math.floor(nowSec / 30);
  const secondsLeft = 30 - (nowSec % 30);

  const toggleTray = (tray: TrayId) =>
    setOpenTray((prev) => (prev === tray ? null : tray));

  const copyCode = (id: string, code: string) => {
    navigator.clipboard?.writeText(code);
    setCopiedId(id);
    setTimeout(() => setCopiedId((p) => (p === id ? null : p)), 1100);
  };

  // First non-touch OATH account for the Instant Quick-2FA Tile
  const quickOath = device?.oathAccounts.find((a) => !a.requiresTouch) ?? null;
  const quickCode = quickOath
    ? isSimulator
      ? rotateMockCode(quickOath.code, epochStep)
      : quickOath.code
    : null;

  const missingCount = backupDiff
    ? backupDiff.missingPasskeys.length + backupDiff.missingOath.length
    : 0;

  const filteredOath = (device?.oathAccounts ?? []).filter((o) => {
    const q = query.trim().toLowerCase();
    return (
      !q ||
      o.issuer.toLowerCase().includes(q) ||
      o.account.toLowerCase().includes(q)
    );
  });

  return (
    <div className="flex flex-col gap-2 p-2.5">
      {/* Compact Header Row */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2 min-w-0">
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
              onClick={() => {
                navigator.clipboard?.writeText(device.serial);
                setCopiedSerial(true);
                setTimeout(() => setCopiedSerial(false), 1100);
              }}
              className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums text-[var(--mac-text-3)] hover:text-[var(--mac-text-1)] transition-colors cursor-pointer"
              title="Copy serial"
            >
              <span>v{device.firmware}</span>
              {copiedSerial ? (
                <Check className="h-2.5 w-2.5" style={{ color: "var(--mac-green-text)" }} />
              ) : (
                <Copy className="h-2.5 w-2.5 opacity-60" />
              )}
            </button>
          )}
        </div>

        <button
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
      </div>

      {/* Unplugged Compact State */}
      {!device ? (
        <div className="mac-group flex items-center justify-between px-3.5 py-4">
          <div className="flex items-center gap-2.5">
            <Usb className="h-5 w-5 text-[var(--mac-text-3)]" />
            <span className="text-[12.5px] font-medium text-[var(--mac-text-2)]">
              Insert key or tap NFC
            </span>
          </div>
          <button
            onClick={() => toggleTray("diff")}
            className="rounded-full px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
            style={{ background: "var(--mac-accent)" }}
          >
            Vault
          </button>
        </div>
      ) : (
        <>
          {/* Compact Hardware + Telemetry Strip */}
          <div className="mac-group flex items-center justify-between gap-2 px-3 py-2.5">
            <div className="scale-90 origin-left -my-2">
              <YubiKeyIllustration
                formFactor={device.formFactor}
                connected={device.connected}
              />
            </div>

            {/* Live Capacity Micro-Telemetry */}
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

          {/* Control Center 2x2 Instant Action Tiles */}
          <div className="grid grid-cols-2 gap-2">
            {/* Tile 1: Touch Guard Instant Toggle */}
            <button
              onClick={() => onToggleOtpGuard(!device.otpUsbEnabled)}
              disabled={device.otpSlots.length === 0}
              className="mac-group flex items-center gap-2.5 px-2.5 py-2 text-left transition-all hover:bg-[var(--mac-card-hover)] active:scale-[0.98] disabled:opacity-45 cursor-pointer"
            >
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors"
                style={{
                  background: !device.otpUsbEnabled
                    ? "var(--mac-accent)"
                    : "var(--mac-seg-bg)",
                  color: !device.otpUsbEnabled ? "#ffffff" : "var(--mac-text-2)",
                }}
              >
                <Shield className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <div className="truncate text-[11.5px] font-semibold text-[var(--mac-text-1)]">
                  Touch Guard
                </div>
                <div className="text-[10px] text-[var(--mac-text-2)]">
                  {device.otpSlots.length === 0
                    ? "N/A"
                    : !device.otpUsbEnabled
                      ? "On"
                      : "Off"}
                </div>
              </div>
            </button>

            {/* Tile 2: Instant 1-Click Quick 2FA Copy */}
            <button
              onClick={() =>
                quickOath && quickCode && copyCode("quick", quickCode)
              }
              disabled={!quickOath}
              className="mac-group flex items-center gap-2.5 px-2.5 py-2 text-left transition-all hover:bg-[var(--mac-card-hover)] active:scale-[0.98] disabled:opacity-45 cursor-pointer"
            >
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                style={{
                  background:
                    copiedId === "quick"
                      ? "var(--mac-green)"
                      : "var(--mac-accent-soft)",
                  color:
                    copiedId === "quick" ? "#ffffff" : "var(--mac-accent)",
                }}
              >
                {copiedId === "quick" ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" />
                )}
              </span>
              <div className="min-w-0">
                <div className="truncate text-[11.5px] font-semibold text-[var(--mac-text-1)]">
                  {quickOath ? quickOath.issuer : "2FA"}
                </div>
                <div className="font-mono text-[10.5px] font-medium tabular-nums text-[var(--mac-text-2)]">
                  {copiedId === "quick"
                    ? "Copied"
                    : quickCode
                      ? `${quickCode.slice(0, 3)} ${quickCode.slice(3)}`
                      : "None"}
                </div>
              </div>
            </button>

            {/* Tile 3: Backup Sync Status (Opens Diff Tray) */}
            <button
              onClick={() => toggleTray("diff")}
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

            {/* Tile 4: FIDO2 PIN Lock Toggle */}
            <button
              onClick={() => setPinUnlocked((v) => !v)}
              className="mac-group flex items-center gap-2.5 px-2.5 py-2 text-left transition-all hover:bg-[var(--mac-card-hover)] active:scale-[0.98] cursor-pointer"
            >
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                style={{
                  background: pinUnlocked
                    ? "var(--mac-accent)"
                    : "var(--mac-seg-bg)",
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
        </>
      )}

      {/* Collapsible Trays (Progressive Disclosure) */}
      <div className="mac-group divide-y divide-[var(--mac-separator)] overflow-hidden">
        {/* Tray 1: 2FA Codes */}
        {device?.capacities.oath.supported && (
          <div>
            <button
              onClick={() => toggleTray("codes")}
              className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-[var(--mac-row-hover)] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                {openTray === "codes" ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--mac-text-3)]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--mac-text-3)]" />
                )}
                <span className="text-[12px] font-medium text-[var(--mac-text-1)]">
                  2FA Codes
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10.5px] tabular-nums text-[var(--mac-text-3)]">
                  {secondsLeft}s
                </span>
                <span className="rounded-full bg-[var(--mac-seg-bg)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--mac-text-2)]">
                  {device.oathAccounts.length}
                </span>
              </div>
            </button>

            {openTray === "codes" && (
              <div className="border-t border-[var(--mac-separator)] px-2 pb-2 pt-1.5">
                <div className="relative mb-1.5">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--mac-text-3)]" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter"
                    className="w-full rounded-md py-1 pl-7 pr-2 text-[11.5px] text-[var(--mac-text-1)] placeholder:text-[var(--mac-text-3)] focus:outline-none"
                    style={{ background: "var(--mac-input-bg)" }}
                  />
                </div>
                <div className="mac-scroll max-h-[144px] space-y-0.5 overflow-y-auto">
                  {filteredOath.map((item) => {
                    const liveCode = isSimulator
                      ? rotateMockCode(item.code, epochStep)
                      : item.code;
                    const locked =
                      item.requiresTouch && !unlockedTouchIds.has(item.id);
                    const copied = copiedId === item.id;

                    return (
                      <button
                        key={item.id}
                        onClick={() =>
                          locked
                            ? setUnlockedTouchIds((s) => new Set(s).add(item.id))
                            : copyCode(item.id, liveCode)
                        }
                        className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left hover:bg-[var(--mac-row-hover)] transition-colors cursor-pointer"
                      >
                        <span className="flex min-w-0 items-center gap-1.5 truncate text-[12px] font-medium text-[var(--mac-text-1)]">
                          {item.issuer}
                          {item.requiresTouch && (
                            <Fingerprint className="h-3 w-3 shrink-0 text-[var(--mac-text-3)]" />
                          )}
                        </span>
                        {locked ? (
                          <span
                            className="text-[10.5px] font-medium"
                            style={{ color: "var(--mac-accent)" }}
                          >
                            Touch
                          </span>
                        ) : copied ? (
                          <span
                            className="inline-flex items-center gap-0.5 text-[11px] font-medium"
                            style={{ color: "var(--mac-green-text)" }}
                          >
                            <Check className="h-3 w-3" />
                            Copied
                          </span>
                        ) : (
                          <span className="font-mono text-[13px] font-semibold tracking-wider tabular-nums text-[var(--mac-text-1)]">
                            {liveCode.slice(0, 3)} {liveCode.slice(3)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tray 2: Passkeys & PIV */}
        {device && (
          <div>
            <button
              onClick={() => toggleTray("passkeys")}
              className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-[var(--mac-row-hover)] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                {openTray === "passkeys" ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--mac-text-3)]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--mac-text-3)]" />
                )}
                <span className="text-[12px] font-medium text-[var(--mac-text-1)]">
                  Passkeys &amp; Certs
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {device.transports.includes("NFC") && (
                  <Wifi className="h-3 w-3 text-[var(--mac-text-3)]" />
                )}
                <span className="rounded-full bg-[var(--mac-seg-bg)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--mac-text-2)]">
                  {device.passkeys.length}
                </span>
              </div>
            </button>

            {openTray === "passkeys" && (
              <div className="mac-scroll max-h-[144px] border-t border-[var(--mac-separator)] px-2 py-1.5 overflow-y-auto">
                {!pinUnlocked ? (
                  <div className="py-3 text-center">
                    <button
                      onClick={() => setPinUnlocked(true)}
                      className="rounded-lg px-3 py-1 text-[11px] font-medium text-white cursor-pointer"
                      style={{ background: "var(--mac-accent)" }}
                    >
                      Unlock FIDO PIN
                    </button>
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    {device.passkeys.map((pk) => (
                      <div
                        key={pk.id}
                        className="group flex items-center justify-between rounded-lg px-2 py-1 hover:bg-[var(--mac-row-hover)]"
                      >
                        <span className="truncate text-[11.5px] font-medium text-[var(--mac-text-1)]">
                          {pk.rpId}
                        </span>
                        <button
                          onClick={() => onDeletePasskey(pk.id)}
                          className="p-0.5 text-[var(--mac-text-3)] opacity-0 hover:text-[var(--mac-red-text)] group-hover:opacity-100 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    {device.pivSlots.map((slot) => (
                      <div
                        key={slot.slot}
                        className="flex items-center justify-between rounded-lg px-2 py-1 text-[11px]"
                      >
                        <span className="font-mono text-[var(--mac-text-2)]">
                          PIV {slot.slot} · {slot.algorithm}
                        </span>
                        <span
                          className="font-mono tabular-nums"
                          style={{
                            color:
                              slot.daysUntilExpiry <= 30
                                ? "var(--mac-red-text)"
                                : "var(--mac-text-3)",
                          }}
                        >
                          {slot.daysUntilExpiry}d
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tray 3: Backup Diff */}
        {backupDiff && (
          <div>
            <button
              onClick={() => toggleTray("diff")}
              className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-[var(--mac-row-hover)] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                {openTray === "diff" ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--mac-text-3)]" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--mac-text-3)]" />
                )}
                <span className="text-[12px] font-medium text-[var(--mac-text-1)]">
                  Backup Diff
                </span>
              </div>
              <span
                className="font-mono text-[10.5px] font-semibold tabular-nums"
                style={{
                  color:
                    missingCount === 0
                      ? "var(--mac-green-text)"
                      : "var(--mac-orange-text)",
                }}
              >
                {missingCount === 0 ? "Synced" : `-${missingCount}`}
              </span>
            </button>

            {openTray === "diff" && (
              <div className="border-t border-[var(--mac-separator)] px-2.5 py-2 space-y-2">
                <div className="flex flex-wrap gap-1">
                  {backupDiff.missingPasskeys.map((pk) => (
                    <span
                      key={pk.id}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--mac-text-1)]"
                      style={{ background: "var(--mac-input-bg)" }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ background: "var(--mac-accent)" }}
                      />
                      {pk.rpId}
                    </span>
                  ))}
                  {backupDiff.missingOath.map((o) => (
                    <span
                      key={o.id}
                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--mac-text-1)]"
                      style={{ background: "var(--mac-input-bg)" }}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ background: "var(--mac-orange)" }}
                      />
                      {o.issuer}
                    </span>
                  ))}
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard?.writeText(
                      generateRecoveryMarkdown(vaultDevices, backupDiff),
                    );
                    setExported(true);
                    setTimeout(() => setExported(false), 1400);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-medium text-white cursor-pointer"
                  style={{ background: "var(--mac-accent)" }}
                >
                  {exported ? (
                    <>
                      <Check className="h-3 w-3" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Copy Recovery List
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
