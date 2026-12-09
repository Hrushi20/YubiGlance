interface Props {
  value: number;
  max: number;
  color: string;
  size?: number;
}

export function MiniRing({ value, max, color, size = 26 }: Props) {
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
