import { tokens } from "@kazimo/shared";

const TILT = "rotate(-6 12 12)";
const SUN = { cx: 14.1, cy: 15.2, r: 3.6 } as const;
const PRINT =
  "M6.90 2.80H17.10A3.4 3.4 0 0 1 20.50 6.20V17.80A3.4 3.4 0 0 1 17.10 21.20H6.90A3.4 3.4 0 0 1 3.50 17.80V6.20A3.4 3.4 0 0 1 6.90 2.80ZM7.90 5.80H16.10A1.4 1.4 0 0 1 17.50 7.20V14.00A1.4 1.4 0 0 1 16.10 15.40H7.90A1.4 1.4 0 0 1 6.50 14.00V7.20A1.4 1.4 0 0 1 7.90 5.80Z";

export function KazimoSymbol({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <g transform={TILT}>
        <circle cx={SUN.cx} cy={SUN.cy} r={SUN.r} fill={tokens.color.voice} />
        <path d={PRINT} fill={tokens.theme.day.ink} fillRule="evenodd" />
      </g>
    </svg>
  );
}
