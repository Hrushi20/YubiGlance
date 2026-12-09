import { useEffect, useMemo, useState } from "react";
import { KeyRound, Shield, Wifi } from "lucide-react";
import { MOCK_KEYS, SIMULATOR_PRESETS } from "./data/mockKeys";
import {
  computeBackupDiff,
  isTauriRuntime,
  scanRealYubiKey,
  toggleRealOtpInterface,
} from "./lib/yubikey";
import type { YubiKeyDevice } from "./types/yubikey";
import { ControlCenterPopover } from "./components/ControlCenterPopover";

export default function App() {
  const inTauri = isTauriRuntime();
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [popoverOpen, setPopoverOpen] = useState(true);
  const [simulatorKey, setSimulatorKey] = useState<string>("5c-nfc");
  const [vaultMap, setVaultMap] = useState<Record<string, YubiKeyDevice>>(() =>
    structuredClone(MOCK_KEYS),
  );
  const [realDevice, setRealDevice] = useState<YubiKeyDevice | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (!inTauri) return;
    let active = true;
    const poll = async () => {
      const found = await scanRealYubiKey();
      if (active) setRealDevice(found);
    };
    poll();
    const id = setInterval(poll, 3000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [inTauri]);

  const isSimulator = !inTauri || !realDevice;
  const activeDevice: YubiKeyDevice | null =
    inTauri && realDevice
      ? realDevice
      : simulatorKey === "unplugged"
        ? null
        : (vaultMap[simulatorKey] ?? null);

  const vaultDevices = useMemo(() => Object.values(vaultMap), [vaultMap]);

  const backupDiff = useMemo(() => {
    const primary = vaultMap["5c-nfc"];
    const backup = vaultMap["5c-nano"];
    if (!primary || !backup) return null;
    return computeBackupDiff(primary, backup);
  }, [vaultMap]);

  const handleToggleOtpGuard = async (otpUsbEnabled: boolean) => {
    if (inTauri && realDevice) {
      await toggleRealOtpInterface(otpUsbEnabled);
      setRealDevice({ ...realDevice, otpUsbEnabled });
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

  const handleDeletePasskey = (passkeyId: string) => {
    if (!activeDevice) return;
    if (inTauri && realDevice) {
      setRealDevice({
        ...realDevice,
        passkeys: realDevice.passkeys.filter((p) => p.id !== passkeyId),
      });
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
        onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
        onToggleOtpGuard={handleToggleOtpGuard}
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
        {/* Left: Apple + App menus */}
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

        {/* Right: Live Telemetry Menu Bar Icon (Click to Toggle Anchored Popover) */}
        <div className="flex items-center gap-2.5">
          <button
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

      {/* Discreet Bottom Simulator Dock for testing models in browser */}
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
    </div>
  );
}
