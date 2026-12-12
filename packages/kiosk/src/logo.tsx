import { tokens } from "@kazimo/shared";

const STROKE = {
  fill: "none",
  strokeWidth: 3.4,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export function KazimoSymbol({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <g stroke={tokens.theme.day.ink} {...STROKE}>
        <path d="M6.6 3.2V20.8" />
        <path d="M8.2 15.2L12.6 11" />
        <path d="M10.4 13.2L16.6 20.8" />
      </g>
      <circle cx="16.9" cy="7.1" r="2.5" fill={tokens.color.voice} />
    </svg>
  );
}
