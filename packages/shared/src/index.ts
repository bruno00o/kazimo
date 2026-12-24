export { A2UI_ICONS, type A2uiIcon, type A2uiNode } from "./a2ui";
export { fromBase64Url, toBase64Url } from "./base64url";
export {
  CONTACT_EVENT_TYPE,
  CONTROL_ADMIN_POWER_LEVEL,
  CONTROL_EVENT_TYPE,
  type ContactContent,
  contactContentWithTint,
  contactOf,
  contactStateKeyOf,
  contactUserIdOf,
  DEFAULT_FRAME_LANGUAGE,
  FRAME_EVENT_TYPE,
  FRAME_LANGUAGE_NAMES,
  FRAME_LANGUAGES,
  type FrameContact,
  type FrameLanguage,
  type FrameSettings,
  type FrameSettingsContent,
  type FrameStatusContent,
  frameLanguageOf,
  frameSettingsEqual,
  frameSettingsOf,
  frameSettingsWith,
  frameStatusOf,
  isFrameLanguage,
  NO_FRAME_SETTINGS,
  SETTINGS_EVENT_TYPE,
  SETTINGS_STATE_KEY,
  tintOfContent,
} from "./control";
export { controlAdminsOf, type RoomAuthority, roomCreatorsOf } from "./control-admins";
export {
  DIAL_BAUD_RATE,
  DIAL_BUTTON_KINDS,
  DIAL_BUTTONS,
  DIAL_CAPABILITIES,
  DIAL_HEARTBEAT_MS,
  DIAL_ICONS,
  DIAL_LABEL_MAX_LENGTH,
  DIAL_LISTEN_STATES,
  DIAL_SILENCE_MS,
  type DialButton,
  type DialButtonKind,
  type DialCapability,
  type DialCommand,
  type DialEvent,
  type DialIcon,
  type DialLabelSet,
  type DialLabels,
  type DialListenState,
  dialLabelsCommand,
  dialScreenCommand,
  encodeDialCommand,
  isDialTint,
  parseDialEvent,
} from "./dial";
export {
  confirmMatches,
  DEVICE_ID_ENTROPY_BYTES,
  DEVICE_ID_LENGTH,
  deviceIdFrom,
  ENROLL_BODY_MAX_BYTES,
  ENROLL_HELLO_PATH,
  ENROLL_MAX_FAILURES,
  ENROLL_PATH,
  ENROLL_PORT,
  ENROLL_QR_KIND,
  ENROLL_QR_LIFETIME_MS,
  ENROLL_SECRET_BYTES,
  ENROLL_STATUSES,
  ENROLL_VERSION,
  type EnrollEnvelope,
  type EnrollHello,
  type EnrollmentPayload,
  type EnrollQr,
  type EnrollResponse,
  type EnrollStatus,
  enrollConfirm,
  enrollEnvelopeOf,
  enrollHelloOf,
  enrollmentPayloadOf,
  enrollQrPayload,
  enrollResponseOf,
  FRAME_USERNAME_PREFIX,
  frameSessionScope,
  isFrameDeviceId,
  isLanAddress,
  isPrivateIpv4,
  type OpenedEnrollment,
  openEnrollment,
  parseEnrollQr,
  sealEnrollment,
} from "./enrollment";
export { generateKeyPair, type HpkeContext, type HpkeKeyPair } from "./hpke";
export {
  codesMatch,
  formatPairingCode,
  normalizePairingCode,
  PAIRING_CODE_ALPHABET,
  PAIRING_CODE_LENGTH,
  PAIRING_QR_KIND,
  pairingQrPayload,
} from "./pairing";
export {
  isRingDeviceToken,
  parseRingPushPayload,
  parseRingRequest,
  RING_EVENT_TYPE,
  RING_MAX_CALL_ID_LENGTH,
  RING_MAX_CALLER_NAME_LENGTH,
  RING_MAX_DEVICE_TOKENS,
  RING_PATH,
  RING_PAYLOAD_VERSION,
  RING_STALE_REASONS,
  type RingDevice,
  type RingDevicesContent,
  type RingErrorCode,
  type RingErrorResponse,
  type RingPushPayload,
  type RingRequest,
  type RingRequestField,
  type RingRequestReading,
  type RingResponse,
  type RingResult,
  readRingRequest,
  ringDeviceIsCurrent,
  ringDevicesOf,
  ringPushIsLive,
  ringTokenIsStale,
  ringTokensOf,
  withoutRingTokens,
  withRingDevice,
} from "./ring";
export { isRoomId, ROOM_ID_MAX_LENGTH } from "./room-id";
export {
  assignTints,
  fallbackTint,
  isPersonTint,
  nextTint,
  PERSON_TINTS,
  type PersonTint,
  type TintClaim,
  type TintTones,
  tonesOf,
} from "./tints";
export { type Tokens, tokens } from "./tokens";

import type { A2uiIcon, A2uiNode } from "./a2ui";
import type { FrameLanguage, FrameSettings } from "./control";
import type { DialEvent, DialLabelSet, DialListenState } from "./dial";
import type { PersonTint } from "./tints";

export type KioskState =
  | { kind: "idle"; photo: PhotoRef | null; activity?: ActivitySummary }
  | { kind: "incoming-call"; caller: Person }
  | { kind: "in-call"; caller: Person }
  | { kind: "message"; from: Person; text?: string; photo?: PhotoRef }
  | { kind: "degraded" }
  | { kind: "faces"; people: Person[]; focused: number; activity?: ActivitySummary }
  | { kind: "assistant"; tree: A2uiNode };

export interface UnreadItem {
  userId: string;
  from: string;
  tint?: PersonTint;
  kind: "text" | "photo";
  body: string | null;
  timestamp: number;
}

export interface MissedCall {
  userId: string;
  from: string;
  timestamp: number;
}

export interface ActivitySummary {
  unread: UnreadItem[];
  missed: MissedCall[];
  ringing: { from: string } | null;
}

export interface Person {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  tint: PersonTint;
}

export interface PhotoRef {
  url: string;
  caption: string | null;
  sender: string | null;
  timestamp: number;
}

export interface Contact {
  userId: string;
  displayName: string;
  roomId: string;
}

export type RingDevices = Record<string, string[]>;

export interface HistoryMessage {
  from: string;
  kind: "text" | "photo";
  body: string | null;
  timestamp: number;
}

export interface PhotosResult {
  shown: number;
  from: string | null;
  timestamp: number | null;
}

export interface Announcement {
  from: string;
  kind: "text" | "photo" | "unshowable";
  body: string | null;
}

export type Presence = "present" | "absent" | "unknown";

export interface WeatherSummary {
  tempC: number;
  icon: A2uiIcon;
}

export const CAPTURE_SAMPLE_RATE = 16000;

export type DaemonToKiosk =
  | { type: "state"; state: KioskState }
  | { type: "config"; config: KioskConfig }
  | { type: "assistant"; tree: A2uiNode | null }
  | { type: "weather"; weather: WeatherSummary | null }
  | { type: "presence"; presence: Presence }
  | { type: "wake" }
  | { type: "thinking"; on: boolean }
  | { type: "listen"; s: DialListenState; followup: boolean }
  | { type: "noisy" }
  | { type: "answer-call" }
  | { type: "activity-clear"; what: "unread" | "missed" }
  | { type: "place-call"; roomId: string }
  | { type: "send-message"; roomId: string; text: string }
  | { type: "show-photos"; id: number; userId: string | null }
  | { type: "history-request"; id: number; roomId: string; limit: number }
  | { type: "ring-stale"; userId: string; tokens: string[] }
  | { type: "dial"; event: DialEvent }
  | { type: "voice-stop-ack" }
  | { type: "lang"; lang: string };

export type KioskToDaemon =
  | { type: "ready" }
  | { type: "event"; name: KioskEvent }
  | { type: "capture-start" }
  | { type: "capture-end" }
  | { type: "playback-start" }
  | { type: "playback-end" }
  | { type: "voice-stopped" }
  | { type: "call-state"; active: boolean; answered?: boolean }
  | { type: "call-placed"; roomId: string }
  | { type: "fault"; reason: string }
  | { type: "activity"; activity: ActivitySummary }
  | { type: "announce"; announcement: Announcement }
  | { type: "contacts"; contacts: Contact[] }
  | { type: "ring-devices"; devices: RingDevices }
  | { type: "history"; id: number; messages: HistoryMessage[] }
  | { type: "photos-result"; id: number; result: PhotosResult }
  | { type: "dial-labels"; labels: DialLabelSet }
  | { type: "dial-screen"; on: boolean }
  | { type: "frame-settings"; settings: FrameSettings }
  | { type: "bootstrap-done" };

export type KioskReply = Extract<KioskToDaemon, { type: "history" } | { type: "photos-result" }>;

export type KioskEvent = "call-connected" | "call-ended" | "media-error";

export interface KioskConfig {
  homeserverUrl: string;
  userId: string;
  deviceId: string;
  roomId: string | null;
  contacts: string[] | null;
  mic: string | null;
  lang: string;
  idleReturnSeconds: number;
  autoAnswerDelayMs: number;
  nightStartHour: number;
  nightEndHour: number;
  pairing: { code: string } | null;
  enrollment: { qr: string } | null;
  bootstrap: FrameBootstrap | null;
}

export interface FrameBootstrap {
  adminUserId: string;
  lang: FrameLanguage | null;
}
