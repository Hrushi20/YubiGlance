import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { KeyRound, Shield, Wifi } from "lucide-react";
import { MOCK_KEYS, SIMULATOR_PRESETS } from "./data/mockKeys";
import {
  computeBackupDiff,
  hideNativePopover,
  isTauriRuntime,
  quitNativeApp,
  resolveHardwareAdapter,
  setNativeWindowTheme,
} from "./lib/yubikey";
import type { YubiKeyDevice } from "./types/yubikey";
import { ControlCenterPopover } from "./components/ControlCenterPopover";

export default function App() {
  const inTauri = isTauriRuntime();
  const hardwareAdapter = useMemo(() => resolveHardwareAdapter(), []);
  const isSimulator = !hardwareAdapter;

  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-color-scheme: dark)").matches
    ) {
      return "dark";
    }
    return "light";
  });
  const [userOverrodeTheme, setUserOverrodeTheme] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(true);
  const [simulatorKey, setSimulatorKey] = useState<string>("5c-nfc");
  // Bind unlocked FIDO PIN strictly to a single device serial; never sent on background polls
  const [pinSession, setPinSession] = useState<{
    serial: string;
    pin: string;
  } | null>(null);
  const [vaultMap, setVaultMap] = useState<Record<string, YubiKeyDevice>>(() =>
    structuredClone(MOCK_KEYS),
  );
  // Real hardware offline vault (stored locally, zero secrets, never mixed with mock keys)
  const [realVault, setRealVault] = useState<Record<string, YubiKeyDevice>>(
    () => {
      if (typeof window === "undefined") return {};
      try {
        const raw = window.localStorage.getItem("yk_offline_vault_v1");
        return raw ? (JSON.parse(raw) as Record<string, YubiKeyDevice>) : {};
      } catch {
        return {};
      }
    },
  );
  const [realDevice, setRealDevice] = useState<YubiKeyDevice | null>(null);
  const [otpUpdating, setOtpUpdating] = useState(false);
  const otpUpdatingRef = useRef(false);
  const scanInFlightRef = useRef(false);

  const recordRealSnapshot = useCallback(
    (dev: YubiKeyDevice, authoritativePasskeys = false) => {
      // Strip transient TOTP codes before persisting offline inventory metadata.
      // Preserve previously recorded passkeys unless this was a PIN-authenticated scan.
      setRealVault((prev) => {
        const existing = prev[dev.serial];
        const sanitized: YubiKeyDevice = {
          ...dev,
          oathAccounts: dev.oathAccounts.map((a) => ({ ...a, code: "" })),
          passkeys: authoritativePasskeys
            ? dev.passkeys
            : (existing?.passkeys ?? dev.passkeys),
        };
        const next = { ...prev, [dev.serial]: sanitized };
        try {
          window.localStorage.setItem("yk_offline_vault_v1", JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    if (inTauri) {
      void setNativeWindowTheme(theme);
    }
  }, [theme, inTauri]);

  useEffect(() => {
    if (!inTauri) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void hideNativePopover();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [inTauri]);

  useEffect(() => {
    if (userOverrodeTheme || typeof window === "undefined" || !window.matchMedia) {
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e: MediaQueryListEvent) => {
      setTheme(e.matches ? "dark" : "light");
    };
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [userOverrodeTheme]);

  // Background poll NEVER submits a FIDO PIN and never overlaps with an in-flight scan
  const pollHardware = useCallback(async () => {
    if (!hardwareAdapter || scanInFlightRef.current) return;
    scanInFlightRef.current = true;
    try {
      const found = await hardwareAdapter.scan();
      if (!found) {
        setPinSession(null);
        setRealDevice(null);
        return;
      }
      setPinSession((prev) =>
        prev && prev.serial === found.serial ? prev : null,
      );
      setRealDevice((prev) => {
        // Preserve unlocked passkeys only while the exact same serial stays connected
        const merged =
          prev && prev.serial === found.serial
            ? {
                ...found,
                passkeys:
                  prev.passkeys.length > 0 ? prev.passkeys : found.passkeys,
                otpUsbEnabled: otpUpdatingRef.current
                  ? prev.otpUsbEnabled
                  : found.otpUsbEnabled,
              }
            : found;
        recordRealSnapshot(merged);
        return merged;
      });
    } finally {
      scanInFlightRef.current = false;
    }
  }, [hardwareAdapter, recordRealSnapshot]);

  // Sequential polling: schedules the next scan 3s AFTER the current one finishes
  useEffect(() => {
    if (!hardwareAdapter) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const loop = async () => {
      await pollHardware();
      if (!cancelled) {
        timer = setTimeout(loop, 3000);
      }
    };
    loop();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [hardwareAdapter, pollHardware]);

  const activeDevice: YubiKeyDevice | null = hardwareAdapter
    ? realDevice
    : simulatorKey === "unplugged"
      ? null
      : (vaultMap[simulatorKey] ?? null);

  const vaultDevices = useMemo(
    () =>
      hardwareAdapter ? Object.values(realVault) : Object.values(vaultMap),
    [hardwareAdapter, realVault, vaultMap],
  );

  const backupDiff = useMemo(() => {
    if (hardwareAdapter) {
      if (!realDevice) return null;
      const otherKey = Object.values(realVault).find(
        (d) => d.serial !== realDevice.serial,
      );
      if (!otherKey) return null;
      return computeBackupDiff(realDevice, otherKey);
    }
    const primary = vaultMap["5c-nfc"];
    const backup = vaultMap["5c-nano"];
    if (!primary || !backup) return null;
    return computeBackupDiff(primary, backup);
  }, [hardwareAdapter, realDevice, realVault, vaultMap]);

  const handleToggleOtpGuard = async (otpUsbEnabled: boolean) => {
    if (hardwareAdapter && realDevice) {
      if (otpUpdatingRef.current) return;
      const targetSerial = realDevice.serial;
      const previousEnabled = realDevice.otpUsbEnabled;
      otpUpdatingRef.current = true;
      setOtpUpdating(true);
      // Optimistically reflect the toggle immediately so the UI feels responsive
      setRealDevice((prev) =>
        prev && prev.serial === targetSerial
          ? { ...prev, otpUsbEnabled }
          : prev,
      );
      try {
        const ok = await hardwareAdapter.toggleOtp(otpUsbEnabled, targetSerial);
        if (ok) {
          setRealDevice((prev) => {
            if (!prev || prev.serial !== targetSerial) return prev;
            const next = { ...prev, otpUsbEnabled };
            recordRealSnapshot(next);
            return next;
          });
        } else {
          setRealDevice((prev) =>
            prev && prev.serial === targetSerial
              ? { ...prev, otpUsbEnabled: previousEnabled }
              : prev,
          );
        }
      } finally {
        otpUpdatingRef.current = false;
        setOtpUpdating(false);
      }
      return;
    }
    if (!activeDevice) return;
    setVaultMap((prev) => ({
      ...prev,
      [simulatorKey]: {
        ...prev[simulatorKey],
        otpUsbEnabled,
      },
    }));
  };

  const handleUnlockFidoPin = async (pin?: string): Promise<string | null> => {
    if (!hardwareAdapter) return null;
    if (!pin) return "Enter your FIDO2 PIN";
    if (!realDevice) return "No YubiKey detected";
    const expectedSerial = realDevice.serial;
    const found = await hardwareAdapter.scan(pin, expectedSerial);
    if (!found || found.serial !== expectedSerial) {
      setPinSession(null);
      setRealDevice(found);
      return "Key changed — please unlock again";
    }
    setRealDevice(found);
    if (found.fidoPinError) {
      setPinSession(null);
      return found.fidoPinError;
    }
    recordRealSnapshot(found, true);
    setPinSession({ serial: found.serial, pin });
    return null;
  };

  const handleLockFidoPin = async () => {
    setPinSession(null);
    if (hardwareAdapter) {
      const found = await hardwareAdapter.scan();
      setRealDevice(found);
    }
  };

  const handleRequestTouchCode = async (_id: string, label: string) => {
    if (!hardwareAdapter || !realDevice) return null;
    return hardwareAdapter.fetchTouchCode(label, realDevice.serial);
  };

  const activeSerial = realDevice?.serial;
  const handleFetchOathCodes = useCallback(async () => {
    if (!hardwareAdapter || !activeSerial) return null;
    return hardwareAdapter.fetchOathCodes(activeSerial);
  }, [hardwareAdapter, activeSerial]);

  const handleDeletePasskey = async (passkeyId: string) => {
    if (!activeDevice) return;
    if (hardwareAdapter && realDevice) {
      if (!pinSession || pinSession.serial !== realDevice.serial) return;
      const ok = await hardwareAdapter.deletePasskey(
        passkeyId,
        pinSession.pin,
        pinSession.serial,
      );
      if (ok) {
        const updated = await hardwareAdapter.scan(
          pinSession.pin,
          pinSession.serial,
        );
        if (updated && updated.serial === pinSession.serial) {
          setRealDevice(updated);
          recordRealSnapshot(updated, true);
        }
      }
      return;
    }
    setVaultMap((prev) => {
      const current = prev[simulatorKey];
      return {
        ...prev,
        [simulatorKey]: {
          ...current,
          passkeys: current.passkeys.filter((p) => p.id !== passkeyId),
          capacities: {
            ...current.capacities,
            fido2: {
              ...current.capacities.fido2,
              used: Math.max(0, current.capacities.fido2.used - 1),
            },
          },
        },
      };
    });
  };

  const popoverPanel = (
    <div
      className={
        inTauri
          ? "mac-popover-native min-h-screen w-screen"
          : "mac-popover w-[312px] rounded-[14px] overflow-hidden"
      }
    >
      <ControlCenterPopover
        device={activeDevice}
        vaultDevices={vaultDevices}
        backupDiff={backupDiff}
        isSimulator={isSimulator}
        theme={theme}
        onToggleTheme={() => {
          setUserOverrodeTheme(true);
          setTheme((t) => (t === "light" ? "dark" : "light"));
        }}
        onQuit={inTauri ? () => void quitNativeApp() : undefined}
        onToggleOtpGuard={handleToggleOtpGuard}
        otpUpdating={otpUpdating}
        onUnlockFidoPin={handleUnlockFidoPin}
        onLockFidoPin={handleLockFidoPin}
        onFetchOathCodes={handleFetchOathCodes}
        onRequestTouchCode={handleRequestTouchCode}
        onDeletePasskey={handleDeletePasskey}
      />
    </div>
  );

  if (inTauri) {
    return popoverPanel;
  }

  return (
    <div
      className={`relative min-h-screen w-full overflow-hidden transition-colors duration-300 ${
        theme === "light" ? "mac-wallpaper-light" : "mac-wallpaper-dark"
      }`}
    >
      {/* Authentic macOS Menu Bar + MacBook Notch */}
      <header
        className="relative flex h-[28px] w-full items-center justify-between px-3.5 text-[12px] backdrop-blur-2xl"
        style={{
          background: "var(--mac-menubar-bg)",
          color: "var(--mac-menubar-text)",
          borderBottom: "0.5px solid var(--mac-popover-border)",
        }}
      >
        <div className="flex items-center gap-4 font-medium">
          <span className="text-[14px]"></span>
          <span className="font-semibold">Finder</span>
          <span className="hidden opacity-75 sm:inline">File</span>
          <span className="hidden opacity-75 sm:inline">Edit</span>
          <span className="hidden opacity-75 sm:inline">View</span>
        </div>

        {/* Center: MacBook Notch Companion Indicator */}
        <div className="pointer-events-none absolute left-1/2 top-0 hidden h-[24px] w-[156px] -translate-x-1/2 items-center justify-between rounded-b-[11px] bg-black px-3 text-[10px] text-white/90 shadow-md md:flex">
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{
              background: activeDevice ? "#30d158" : "#636366",
            }}
          />
          <span className="font-medium tracking-tight text-white/80">
            {activeDevice ? activeDevice.nickname : "No Key"}
          </span>
          <Shield
            className="h-2.5 w-2.5"
            style={{
              color:
                activeDevice && !activeDevice.otpUsbEnabled
                  ? "#30d158"
                  : "rgba(255,255,255,0.35)",
            }}
          />
        </div>

        {/* Right: Live Telemetry Menu Bar Icon */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setPopoverOpen((o) => !o)}
            className="flex items-center gap-1.5 rounded-[5px] px-2 py-0.5 text-[11.5px] font-medium transition-colors cursor-pointer"
            style={{
              background: popoverOpen ? "var(--mac-seg-bg)" : "transparent",
            }}
            title="Toggle YubiKey Popover"
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                background: activeDevice
                  ? "var(--mac-green)"
                  : "var(--mac-text-3)",
              }}
            />
            <KeyRound className="h-3.5 w-3.5" />
            <span className="font-mono text-[11px] tabular-nums">
              {activeDevice
                ? `${activeDevice.capacities.fido2.used}/${activeDevice.capacities.fido2.max}`
                : "—"}
            </span>
          </button>

          <Wifi className="hidden h-3.5 w-3.5 opacity-80 sm:block" />
          <span className="font-medium tabular-nums opacity-85">
            Wed 7:56 PM
          </span>
        </div>
      </header>

      {/* Anchored Popover directly beneath the right-side Menu Bar Icon */}
      <div className="flex w-full justify-end px-4 pt-2 sm:pr-14">
        {popoverOpen && (
          <div className="transition-all duration-200">{popoverPanel}</div>
        )}
      </div>

      {/* Bottom Simulator Dock (only shown in Simulator Mode, hidden when connected to test-server) */}
      {isSimulator && (
        <div className="fixed bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-2xl p-1.5 mac-popover select-none">
          {SIMULATOR_PRESETS.map((preset) => {
            const selected = simulatorKey === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setSimulatorKey(preset.key);
                  setPopoverOpen(true);
                }}
                className={`whitespace-nowrap rounded-xl px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer select-none focus:outline-none ${
                  selected
                    ? "bg-[var(--mac-accent)] text-white shadow-sm"
                    : "bg-transparent text-[var(--mac-text-2)] hover:bg-[var(--mac-row-hover)] hover:text-[var(--mac-text-1)]"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
