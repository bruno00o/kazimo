import type { KioskConfig } from "@kazimo/shared";
import type { DaemonConfig } from "./config";
import type { ResolvedIdentity } from "./identity";

export interface RuntimeKioskConfig extends KioskConfig {
  accessToken: string;
  recoveryPassphrase: string | null;
}

const NO_IDENTITY = "";

export const kioskConfigOf = (
  config: DaemonConfig,
  identity: ResolvedIdentity | null,
  lang: string,
  enrollmentQr: string | null,
): RuntimeKioskConfig => ({
  homeserverUrl: identity?.homeserverUrl ?? NO_IDENTITY,
  userId: identity?.userId ?? NO_IDENTITY,
  deviceId: identity?.deviceId ?? NO_IDENTITY,
  accessToken: identity?.accessToken ?? NO_IDENTITY,
  recoveryPassphrase: identity?.recoveryPassphrase ?? null,
  roomId: config.roomId,
  contacts: config.contacts,
  mic: config.mic,
  lang,
  idleReturnSeconds: config.idleReturnSeconds,
  autoAnswerDelayMs: config.autoAnswerDelayMs,
  nightStartHour: config.nightStartHour,
  nightEndHour: config.nightEndHour,
  pairing: identity?.source === "env" ? config.pairing : null,
  enrollment: identity === null && enrollmentQr !== null ? { qr: enrollmentQr } : null,
  bootstrap: identity?.bootstrap ?? null,
});
