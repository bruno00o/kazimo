import { bytesToUtf8, equalBytes, utf8ToBytes } from "@noble/ciphers/utils.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { fromBase64Url, toBase64Url } from "./base64url";
import { type FrameLanguage, isFrameLanguage } from "./control";
import {
  exportSecret,
  type HpkeContext,
  type HpkeKeyPair,
  openWith,
  sealWith,
  setupRecipient,
  setupSender,
} from "./hpke";

export const ENROLL_QR_KIND = "kazimo-enroll";
export const ENROLL_VERSION = 1;
export const ENROLL_PORT = 8790;
export const ENROLL_HELLO_PATH = "/enroll/hello";
export const ENROLL_PATH = "/enroll";
export const ENROLL_QR_LIFETIME_MS = 10 * 60 * 1000;
export const ENROLL_MAX_FAILURES = 5;
export const ENROLL_SECRET_BYTES = 32;
export const ENROLL_BODY_MAX_BYTES = 16 * 1024;
export const FRAME_USERNAME_PREFIX = "kazimo-";

export const ENROLL_STATUSES = ["enrolled", "unreachable", "already-enrolled", "rejected"] as const;
export type EnrollStatus = (typeof ENROLL_STATUSES)[number];

const PSK_ID = utf8ToBytes("kazimo-enroll");
const INFO = utf8ToBytes(`kazimo-enroll v${ENROLL_VERSION}`);
const ACK_LABEL = utf8ToBytes("kazimo-enroll ack");
const ACK_LENGTH = 32;
const PUBLIC_KEY_BYTES = 32;
const FIRST_SEQUENCE = 0;

export const DEVICE_ID_LENGTH = 10;
export const DEVICE_ID_ENTROPY_BYTES = DEVICE_ID_LENGTH * 2;
const DEVICE_ID_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const MAS_DEVICE_ID = /^[A-Za-z0-9-]{10,}$/;

const MATRIX_API_SCOPE = "urn:matrix:client:api:*";
const MATRIX_DEVICE_SCOPE_PREFIX = "urn:matrix:client:device:";

const USER_ID = /^@[^\s:]+:[^\s:]+(?::[0-9]{1,5})?$/;
const HOMESERVER_URL = /^https?:\/\/[^\s/]+(?:\/[^\s]*)?$/i;
const PORT_MAX = 65535;
const MAX_ADDRESSES = 8;

export const deviceIdFrom = (randomBytes: Uint8Array): string => {
  const largestUnbiasedByte = 256 - (256 % DEVICE_ID_ALPHABET.length);
  let id = "";
  for (const byte of randomBytes) {
    if (id.length === DEVICE_ID_LENGTH) break;
    if (byte < largestUnbiasedByte) id += DEVICE_ID_ALPHABET[byte % DEVICE_ID_ALPHABET.length];
  }
  if (id.length < DEVICE_ID_LENGTH) throw new Error("not enough entropy for a device id");
  return id;
};

export const isFrameDeviceId = (deviceId: string): boolean => MAS_DEVICE_ID.test(deviceId);

export const frameSessionScope = (deviceId: string): string => {
  if (!isFrameDeviceId(deviceId)) throw new Error("frame device id invalid");
  return `${MATRIX_API_SCOPE} ${MATRIX_DEVICE_SCOPE_PREFIX}${deviceId}`;
};

export const isPrivateIpv4 = (host: string): boolean => {
  const parts = host.split(".");
  if (parts.length !== 4) return false;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  if (octets.some((octet) => !Number.isInteger(octet) || octet > 255)) return false;
  const [a = 0, b = 0] = octets;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
};

export const isLanAddress = (address: string): boolean => {
  const [host = "", port = "", ...rest] = address.split(":");
  if (rest.length > 0 || !/^\d{1,5}$/.test(port)) return false;
  const portNumber = Number(port);
  return portNumber > 0 && portNumber <= PORT_MAX && isPrivateIpv4(host);
};

export interface EnrollQr {
  readonly deviceId: string;
  readonly publicKey: Uint8Array;
  readonly secret: Uint8Array;
  readonly addresses: readonly string[];
}

export const enrollQrPayload = (qr: EnrollQr): string =>
  JSON.stringify({
    k: ENROLL_QR_KIND,
    v: ENROLL_VERSION,
    d: qr.deviceId,
    pk: toBase64Url(qr.publicKey),
    s: toBase64Url(qr.secret),
    a: qr.addresses,
  });

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const parseJson = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const parseEnrollQr = (raw: string): EnrollQr | null => {
  const record = asRecord(parseJson(raw));
  if (!record || record.k !== ENROLL_QR_KIND || record.v !== ENROLL_VERSION) return null;
  const { d, pk, s, a } = record;
  if (typeof d !== "string" || !isFrameDeviceId(d)) return null;
  if (typeof pk !== "string" || typeof s !== "string" || !Array.isArray(a)) return null;
  const publicKey = fromBase64Url(pk);
  const secret = fromBase64Url(s);
  if (publicKey?.length !== PUBLIC_KEY_BYTES || secret?.length !== ENROLL_SECRET_BYTES) return null;
  const addresses = a.filter((entry): entry is string => typeof entry === "string" && isLanAddress(entry));
  if (addresses.length === 0) return null;
  return { deviceId: d, publicKey, secret, addresses: addresses.slice(0, MAX_ADDRESSES) };
};

export interface EnrollmentPayload {
  readonly v: typeof ENROLL_VERSION;
  readonly homeserver: string;
  readonly userId: string;
  readonly deviceId: string;
  readonly accessToken: string;
  readonly adminUserId: string;
  readonly lang: FrameLanguage | null;
}

export const enrollmentPayloadOf = (value: unknown): EnrollmentPayload | null => {
  const record = asRecord(value);
  if (!record || record.v !== ENROLL_VERSION) return null;
  const { homeserver, userId, deviceId, accessToken, adminUserId, lang } = record;
  if (typeof homeserver !== "string" || !HOMESERVER_URL.test(homeserver)) return null;
  if (typeof userId !== "string" || !USER_ID.test(userId)) return null;
  if (typeof adminUserId !== "string" || !USER_ID.test(adminUserId)) return null;
  if (typeof deviceId !== "string" || !isFrameDeviceId(deviceId)) return null;
  if (typeof accessToken !== "string" || accessToken.length === 0) return null;
  if (lang !== null && lang !== undefined && !isFrameLanguage(lang)) return null;
  return {
    v: ENROLL_VERSION,
    homeserver: homeserver.replace(/\/+$/, ""),
    userId,
    deviceId,
    accessToken,
    adminUserId,
    lang: lang ?? null,
  };
};

export interface EnrollEnvelope {
  readonly enc: string;
  readonly ct: string;
}

const pskInput = (secret: Uint8Array) => ({ psk: secret, pskId: PSK_ID, info: INFO });

export const sealEnrollment = (
  qr: EnrollQr,
  payload: EnrollmentPayload,
  ephemeral?: HpkeKeyPair,
): { envelope: EnrollEnvelope; context: HpkeContext } => {
  const { enc, context } = setupSender(qr.publicKey, pskInput(qr.secret), ephemeral);
  const ct = sealWith(
    context,
    FIRST_SEQUENCE,
    utf8ToBytes(qr.deviceId),
    utf8ToBytes(JSON.stringify(payload)),
  );
  return { envelope: { enc: toBase64Url(enc), ct: toBase64Url(ct) }, context };
};

export const enrollEnvelopeOf = (value: unknown): EnrollEnvelope | null => {
  const record = asRecord(value);
  if (!record || typeof record.enc !== "string" || typeof record.ct !== "string") return null;
  return { enc: record.enc, ct: record.ct };
};

export type OpenedEnrollment =
  | { readonly ok: true; readonly payload: EnrollmentPayload; readonly context: HpkeContext }
  | { readonly ok: false };

export const openEnrollment = (
  keyPair: HpkeKeyPair,
  secret: Uint8Array,
  deviceId: string,
  envelope: EnrollEnvelope,
): OpenedEnrollment => {
  const enc = fromBase64Url(envelope.enc);
  const ct = fromBase64Url(envelope.ct);
  if (enc?.length !== PUBLIC_KEY_BYTES || !ct) return { ok: false };
  try {
    const context = setupRecipient(enc, keyPair, pskInput(secret));
    const plaintext = openWith(context, FIRST_SEQUENCE, utf8ToBytes(deviceId), ct);
    const payload = enrollmentPayloadOf(parseJson(bytesToUtf8(plaintext)));
    if (!payload || payload.deviceId !== deviceId) return { ok: false };
    return { ok: true, payload, context };
  } catch {
    return { ok: false };
  }
};

const confirmBytes = (context: HpkeContext, status: EnrollStatus, userId: string) =>
  hmac(sha256, exportSecret(context, ACK_LABEL, ACK_LENGTH), utf8ToBytes(`${status}|${userId}`));

export const enrollConfirm = (context: HpkeContext, status: EnrollStatus, userId: string): string =>
  toBase64Url(confirmBytes(context, status, userId));

export interface EnrollResponse {
  readonly status: EnrollStatus;
  readonly confirm: string | null;
}

export const enrollResponseOf = (value: unknown): EnrollResponse | null => {
  const record = asRecord(value);
  if (!record || !(ENROLL_STATUSES as readonly unknown[]).includes(record.status)) return null;
  const confirm = typeof record.confirm === "string" ? record.confirm : null;
  return { status: record.status as EnrollStatus, confirm };
};

export const confirmMatches = (context: HpkeContext, response: EnrollResponse, userId: string): boolean => {
  if (!response.confirm) return false;
  const given = fromBase64Url(response.confirm);
  return given !== null && equalBytes(given, confirmBytes(context, response.status, userId));
};

export interface EnrollHello {
  readonly v: number;
  readonly d: string;
  readonly enrolled: boolean;
}

export const enrollHelloOf = (value: unknown): EnrollHello | null => {
  const record = asRecord(value);
  if (!record || typeof record.v !== "number" || typeof record.d !== "string") return null;
  return { v: record.v, d: record.d, enrolled: record.enrolled === true };
};
