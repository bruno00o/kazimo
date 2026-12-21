import type { A2uiIcon } from "@kazimo/shared";
import type { CSSProperties, ReactNode } from "react";

const DETAIL = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2.2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const CUT: CSSProperties = { stroke: "var(--ground)" };

const CLOUD = "M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z";
const RAISED_CLOUD = "translate(0 -3.5)";
const PHONE =
  "M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384Z";
const MESSAGE =
  "M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z";

export type KioskIcon = (props: { className?: string }) => ReactNode;

const icon =
  (body: ReactNode, base?: string): KioskIcon =>
  ({ className }) => (
    <svg
      className={[base, className].filter(Boolean).join(" ") || undefined}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      {body}
    </svg>
  );

const raisedCloud = <path fill="currentColor" transform={RAISED_CLOUD} d={CLOUD} />;

export const SunIcon = icon(
  <>
    <circle cx="12" cy="12" r="4.6" fill="currentColor" />
    <path
      {...DETAIL}
      d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"
    />
  </>,
  "icon-sun",
);

export const CloudIcon = icon(<path fill="currentColor" d={CLOUD} />);

export const RainIcon = icon(
  <>
    {raisedCloud}
    <path {...DETAIL} d="M8 18.5v3.5M12 18.5v3.5M16 18.5v3.5" />
  </>,
);

export const SnowIcon = icon(
  <>
    {raisedCloud}
    <path {...DETAIL} d="M8 18.5h.01M12 20.5h.01M16 18.5h.01M8 22h.01M16 22h.01" />
  </>,
);

export const FogIcon = icon(
  <>
    {raisedCloud}
    <path {...DETAIL} d="M17 18.5H7M15 22H9" />
  </>,
);

export const StormIcon = icon(
  <>
    {raisedCloud}
    <path {...DETAIL} d="M13 16.5l-2.5 3h3.5l-2.5 3" />
  </>,
);

export const WindIcon = icon(
  <path {...DETAIL} d="M12.8 19.6A2 2 0 1 0 14 16H2M17.5 8a2.5 2.5 0 1 1 2 4H2M9.8 4.4A2 2 0 1 1 11 8H2" />,
);

export const MoonIcon = icon(
  <path
    fill="currentColor"
    d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401Z"
  />,
);

export const PhoneIcon = icon(<path fill="currentColor" d={PHONE} />);

export const PhoneMissedIcon = icon(
  <>
    <path fill="currentColor" d={PHONE} />
    <path {...DETAIL} strokeWidth={2.4} d="M16 2l6 6M22 2l-6 6" />
  </>,
);

export const MessageIcon = icon(<path fill="currentColor" d={MESSAGE} />);

export const CalendarIcon = icon(
  <>
    <rect x="3" y="4" width="18" height="17" rx="2.5" fill="currentColor" />
    <path {...DETAIL} d="M8 2v3M16 2v3" />
    <path {...DETAIL} style={CUT} d="M3 9.5h18M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 17.5h.01M12 17.5h.01" />
  </>,
);

export const MusicIcon = icon(
  <>
    <path {...DETAIL} d="M9 18V5l12-2v13" />
    <circle cx="6" cy="18" r="3" fill="currentColor" />
    <circle cx="18" cy="16" r="3" fill="currentColor" />
  </>,
);

export const ICONS: Record<A2uiIcon, KioskIcon> = {
  sun: SunIcon,
  cloud: CloudIcon,
  rain: RainIcon,
  snow: SnowIcon,
  fog: FogIcon,
  storm: StormIcon,
  wind: WindIcon,
  moon: MoonIcon,
  phone: PhoneIcon,
  message: MessageIcon,
  calendar: CalendarIcon,
  music: MusicIcon,
};
