import type { KeyFormFactor } from "../types/yubikey";

interface Props {
  formFactor: KeyFormFactor;
  connected?: boolean;
}

export function YubiKeyIllustration({ formFactor, connected = true }: Props) {
  const isSecurityKey = formFactor === "security-key-nfc";
  const isNano = formFactor === "usb-c-nano";
  const isBio = formFactor === "usb-a-bio";

  if (isNano) {
    return (
      <svg
        viewBox="0 0 112 60"
        className="h-16 w-28 drop-shadow-[0_6px_14px_rgba(0,0,0,0.22)]"
        fill="none"
      >
        <defs>
          <linearGradient id="yk-metal" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ececf0" />
            <stop offset="50%" stopColor="#c7c7cc" />
            <stop offset="100%" stopColor="#8e8e93" />
          </linearGradient>
          <linearGradient id="yk-nano-shell" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3a3a3c" />
            <stop offset="100%" stopColor="#161618" />
          </linearGradient>
          <linearGradient id="yk-brass" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f5d57a" />
            <stop offset="100%" stopColor="#c49124" />
          </linearGradient>
        </defs>
        <rect x="14" y="17" width="32" height="26" rx="4.5" fill="url(#yk-metal)" />
        <rect x="20" y="22" width="11" height="16" rx="1.5" fill="#636366" opacity="0.4" />
        <rect
          x="44"
          y="11"
          width="52"
          height="38"
          rx="6.5"
          fill="url(#yk-nano-shell)"
          stroke="rgba(255,255,255,0.16)"
          strokeWidth="0.9"
        />
        <rect
          x="84"
          y="16"
          width="8"
          height="28"
          rx="3.5"
          fill="url(#yk-brass)"
          opacity={connected ? "0.95" : "0.4"}
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 152 62"
      className="h-16 w-40 drop-shadow-[0_8px_18px_rgba(0,0,0,0.22)]"
      fill="none"
    >
      <defs>
        <linearGradient id="yk-usb" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ececf0" />
          <stop offset="50%" stopColor="#c7c7cc" />
          <stop offset="100%" stopColor="#8e8e93" />
        </linearGradient>
        <linearGradient id="yk-shell" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={isSecurityKey ? "#20509e" : "#3a3a3c"} />
          <stop offset="100%" stopColor={isSecurityKey ? "#143060" : "#161618"} />
        </linearGradient>
        <linearGradient id="yk-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f5d57a" />
          <stop offset="100%" stopColor="#c49124" />
        </linearGradient>
      </defs>

      <rect
        x="6"
        y={isBio || isSecurityKey ? 15 : 19}
        width="34"
        height={isBio || isSecurityKey ? 32 : 24}
        rx={isBio || isSecurityKey ? 2.5 : 5}
        fill="url(#yk-usb)"
      />
      <rect x="14" y="22" width="9" height="6" rx="1" fill="#48484a" opacity="0.45" />
      <rect x="14" y="34" width="9" height="6" rx="1" fill="#48484a" opacity="0.45" />

      <rect
        x="37"
        y="9"
        width="108"
        height="44"
        rx="9"
        fill="url(#yk-shell)"
        stroke="rgba(255,255,255,0.16)"
        strokeWidth="0.9"
      />

      <circle
        cx="129"
        cy="31"
        r="6.5"
        fill="rgba(0,0,0,0.45)"
        stroke="rgba(255,255,255,0.18)"
        strokeWidth="1"
      />

      {isBio ? (
        <g>
          <rect
            x="66"
            y="17"
            width="28"
            height="28"
            rx="7"
            fill="#141416"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="1"
          />
          <path
            d="M75 31 C75 27.5 77.5 25.5 80 25.5 C82.5 25.5 85 27.5 85 31 C85 34.5 83 37 80 37 M77.8 31 C77.8 29.2 78.8 28 80 28 C81.2 28 82.2 29.2 82.2 31 C82.2 33 81.2 34.5 80 34.5"
            stroke="#c7c7cc"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </g>
      ) : (
        <g>
          <circle
            cx="80"
            cy="31"
            r="13.5"
            fill="rgba(245,213,122,0.06)"
            stroke="url(#yk-gold)"
            strokeWidth="2.1"
            opacity={connected ? "0.95" : "0.4"}
          />
          <text
            x="80"
            y="35"
            textAnchor="middle"
            fill={connected ? "#ecc968" : "#8e8e93"}
            fontSize="13"
            fontWeight="600"
            fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
          >
            y
          </text>
        </g>
      )}
    </svg>
  );
}
