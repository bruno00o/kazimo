import type { Strings } from "./i18n";

const DAY_MS = 86_400_000;
const WEEK_DAYS = 7;
const MINUTE_SECONDS = 60;

const startOfDay = (timestamp: number): number => {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

const daysBetween = (earlier: number, later: number): number =>
  Math.round((startOfDay(later) - startOfDay(earlier)) / DAY_MS);

const pad = (value: number): string => `${value}`.padStart(2, "0");

const clockOf = (timestamp: number, strings: Strings): string => {
  const date = new Date(timestamp);
  return `${date.getHours()}${strings.clockSeparator}${pad(date.getMinutes())}`;
};

const weekdayOf = (timestamp: number, strings: Strings): string =>
  new Date(timestamp).toLocaleDateString(strings.locale, { weekday: "long" });

const shortDateOf = (timestamp: number, strings: Strings): string =>
  new Date(timestamp).toLocaleDateString(strings.locale, { day: "numeric", month: "short" });

const longDateOf = (timestamp: number, strings: Strings): string =>
  new Date(timestamp).toLocaleDateString(strings.locale, { weekday: "long", day: "numeric", month: "long" });

const capitalized = (text: string, strings: Strings): string =>
  text.charAt(0).toLocaleUpperCase(strings.locale) + text.slice(1);

export const listTimeOf = (timestamp: number, now: number, strings: Strings): string => {
  if (timestamp <= 0) return "";
  const days = daysBetween(timestamp, now);
  if (days <= 0) return clockOf(timestamp, strings);
  if (days === 1) return strings.yesterday;
  if (days < WEEK_DAYS) return capitalized(weekdayOf(timestamp, strings), strings);
  return shortDateOf(timestamp, strings);
};

export const dayMarkerOf = (timestamp: number, now: number, strings: Strings): string => {
  const days = daysBetween(timestamp, now);
  if (days <= 0) return strings.today;
  if (days === 1) return strings.yesterday;
  if (days < WEEK_DAYS) return capitalized(weekdayOf(timestamp, strings), strings);
  return capitalized(longDateOf(timestamp, strings), strings);
};

export const elapsedOf = (seconds: number): string => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / MINUTE_SECONDS)}:${pad(whole % MINUTE_SECONDS)}`;
};

export const fill = (template: string, values: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
