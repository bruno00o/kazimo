import type { KioskConfig } from "@kazimo/shared";

export const enrollmentFlipped = (boot: KioskConfig | null, next: KioskConfig): boolean =>
  boot !== null && (boot.enrollment === null) !== (next.enrollment === null);
