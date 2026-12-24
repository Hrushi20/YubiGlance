import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Fingerprint,
  Search,
  Trash2,
  Wifi,
} from "lucide-react";
import type { BackupDiffResult, YubiKeyDevice } from "../types/yubikey";
import {
  copyToClipboard,
  generateRecoveryMarkdown,
  rotateMockCode,
} from "../lib/yubikey";

export type TrayId = "codes" | "passkeys" | "diff" | null;

interface Props {
  device: YubiKeyDevice | null;
  vaultDevices: YubiKeyDevice[];
  backupDiff: BackupDiffResult | null;
  isSimulator: boolean;
  openTray: TrayId;
  onToggleTray: (tray: TrayId) => void;
  pinUnlocked: boolean;
  pinError?: string | null;
  onUnlockPin: (pin?: string) => void;
  nowSec: number;
  secondsLeft: number;
  copiedId: string | null;
  onCopyCode: (id: string, code: string) => void;
  onRequestTouchCode?: (id: string, label: string) => Promise<string | null>;
  onDeletePasskey: (passkeyId: string) => void;
}

export function TraysSection({
  device,
  vaultDevices,
  backupDiff,
  isSimulator,
  openTray,
  onToggleTray,
  pinUnlocked,
  pinError,
  onUnlockPin,
  nowSec,
  secondsLeft,
  copiedId,
  onCopyCode,
  onRequestTouchCode,
  onDeletePasskey,
}: Props) {
  const [query, setQuery] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exported, setExported] = useState(false);
  const [touchCodes, setTouchCodes] = useState<
    Record<string, { code: string; expiresAt: number }>
  >({});

  // Clear all cached touch codes only when the physical key swaps/disconnects
  useEffect(() => {
    setTouchCodes({});
  }, [device?.serial]);

  // Clear pending delete confirmation & PIN input when key, lock state, or tray changes
  useEffect(() => {
    setConfirmDeleteId(null);
    setPinInput("");
  }, [device?.serial, pinUnlocked, openTray]);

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
    <div className="mac-group divide-y divide-[var(--mac-separator)] overflow-hidden">
      {/* Tray 1: 2FA Codes */}
      {device?.capacities.oath.supported && (
        <div>
          <button
            type="button"
            onClick={() => onToggleTray("codes")}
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
              {device.oathPasswordRequired ? (
                <span
                  className="rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                  style={{
                    background: "var(--mac-orange-soft)",
                    color: "var(--mac-orange-text)",
                  }}
                >
                  Locked
                </span>
              ) : (
                <>
                  <span className="font-mono text-[10.5px] tabular-nums text-[var(--mac-text-3)]">
                    {secondsLeft}s
                  </span>
                  <span className="rounded-full bg-[var(--mac-seg-bg)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--mac-text-2)]">
                    {device.oathAccounts.length}
                  </span>
                </>
              )}
            </div>
          </button>

          {openTray === "codes" && (
            <div className="border-t border-[var(--mac-separator)] px-2 pb-2 pt-1.5">
              {device.oathPasswordRequired ? (
                <p className="px-2 py-3 text-center text-[11px] text-[var(--mac-text-2)]">
                  OATH password protected. Run{" "}
                  <code className="font-mono text-[10.5px]">
                    ykman oath access remember
                  </code>{" "}
                  to unlock.
                </p>
              ) : (
                <>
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
                  const period = item.period || 30;
                  const itemStep = Math.floor(nowSec / period);
                  const itemSecondsLeft = period - (nowSec % period);
                  const cached = touchCodes[item.id];
                  const fetched =
                    cached && nowSec < cached.expiresAt ? cached.code : null;
                  const liveCode = fetched
                    ? fetched
                    : isSimulator
                      ? rotateMockCode(item.code, itemStep)
                      : item.code;
                  const locked = item.requiresTouch && !fetched;
                  const copied = copiedId === item.id;

                  return (
                    <button
                      type="button"
                      key={item.id}
                      onClick={async () => {
                        if (locked) {
                          const label = item.account
                            ? `${item.issuer}:${item.account}`
                            : item.issuer;
                          const realCode = onRequestTouchCode
                            ? await onRequestTouchCode(item.id, label)
                            : null;
                          const nextCode =
                            realCode ??
                            (isSimulator
                              ? rotateMockCode(item.code, itemStep)
                              : null);
                          if (nextCode) {
                            const expiresAt = (itemStep + 1) * period;
                            setTouchCodes((prev) => ({
                              ...prev,
                              [item.id]: { code: nextCode, expiresAt },
                            }));
                          }
                        } else {
                          onCopyCode(item.id, liveCode);
                        }
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left hover:bg-[var(--mac-row-hover)] transition-colors cursor-pointer"
                    >
                      <span className="flex min-w-0 items-center gap-1.5 truncate text-[12px] font-medium text-[var(--mac-text-1)]">
                        {item.issuer}
                        {item.requiresTouch && (
                          <Fingerprint className="h-3 w-3 shrink-0 text-[var(--mac-text-3)]" />
                        )}
                        {period !== 30 && (
                          <span className="font-mono text-[9.5px] tabular-nums text-[var(--mac-text-3)]">
                            {itemSecondsLeft}s
                          </span>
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
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tray 2: Passkeys & Certs */}
      {device && (
        <div>
          <button
            type="button"
            onClick={() => onToggleTray("passkeys")}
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
                {device.passkeys.length + device.pivSlots.length}
              </span>
            </div>
          </button>

          {openTray === "passkeys" && (
            <div className="mac-scroll max-h-[144px] border-t border-[var(--mac-separator)] px-2 py-1.5 overflow-y-auto space-y-1.5">
              {!pinUnlocked ? (
                <div className="flex flex-col items-center gap-2 py-2.5">
                  {!isSimulator && (
                    <input
                      type="password"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && pinInput) {
                          const pin = pinInput;
                          setPinInput("");
                          onUnlockPin(pin);
                        }
                      }}
                      placeholder="FIDO2 PIN"
                      className="w-40 rounded-md px-2.5 py-1 text-center font-mono text-[11.5px] text-[var(--mac-text-1)] placeholder:text-[var(--mac-text-3)] focus:outline-none"
                      style={{ background: "var(--mac-input-bg)" }}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const pin = pinInput;
                      setPinInput("");
                      onUnlockPin(pin || undefined);
                    }}
                    className="rounded-lg px-3 py-1 text-[11px] font-medium text-white cursor-pointer"
                    style={{ background: "var(--mac-accent)" }}
                  >
                    Unlock FIDO PIN
                  </button>
                  {pinError && (
                    <span
                      role="alert"
                      className="text-[10.5px] font-medium"
                      style={{ color: "var(--mac-red-text)" }}
                    >
                      {pinError}
                    </span>
                  )}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {device.passkeys.map((pk) => {
                    const confirming = confirmDeleteId === pk.id;
                    return (
                      <div
                        key={pk.id}
                        className="group flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-[var(--mac-row-hover)]"
                      >
                        <span className="truncate text-[11.5px] font-medium text-[var(--mac-text-1)]">
                          {pk.rpId}
                        </span>
                        {confirming ? (
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-0.5 text-[10px] font-medium text-[var(--mac-text-2)] hover:bg-[var(--mac-seg-bg)] cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                onDeletePasskey(pk.id);
                              }}
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-white cursor-pointer"
                              style={{ background: "var(--mac-red)" }}
                            >
                              Delete
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(pk.id)}
                            className="p-0.5 text-[var(--mac-text-3)] opacity-0 hover:text-[var(--mac-red-text)] group-hover:opacity-100 cursor-pointer"
                            title={`Remove ${pk.rpId}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {device.pivSlots.length > 0 && (
                <div className="space-y-0.5 border-t border-[var(--mac-separator)] pt-1">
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
            type="button"
            onClick={() => onToggleTray("diff")}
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
              {missingCount === 0 ? "Covered" : `-${missingCount}`}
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
                type="button"
                onClick={async () => {
                  const ok = await copyToClipboard(
                    generateRecoveryMarkdown(vaultDevices, backupDiff),
                  );
                  if (!ok) return;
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
  );
}
