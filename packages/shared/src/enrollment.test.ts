import { describe, expect, test } from "bun:test";
import { fromBase64Url, toBase64Url } from "./base64url";
import {
  confirmMatches,
  DEVICE_ID_ENTROPY_BYTES,
  deviceIdFrom,
  ENROLL_SECRET_BYTES,
  type EnrollmentPayload,
  type EnrollQr,
  enrollConfirm,
  enrollEnvelopeOf,
  enrollmentPayloadOf,
  enrollQrPayload,
  enrollResponseOf,
  frameSessionScope,
  isLanAddress,
  openEnrollment,
  parseEnrollQr,
  sealEnrollment,
} from "./enrollment";
import { generateKeyPair } from "./hpke";

const DEVICE_ID = "KZ7M3Q9X2A";

const keyPair = generateKeyPair();
const secret = new Uint8Array(ENROLL_SECRET_BYTES).map((_, index) => index + 1);

const QR: EnrollQr = {
  deviceId: DEVICE_ID,
  publicKey: keyPair.publicKey,
  secret,
  addresses: ["192.168.1.23:8790"],
};

const PAYLOAD: EnrollmentPayload = {
  v: 1,
  homeserver: "https://matrix.example.org",
  userId: "@kazimo-abc123:example.org",
  deviceId: DEVICE_ID,
  accessToken: "mpt_fixture",
  adminUserId: "@admin:example.org",
  lang: "pt-PT",
};

describe("base64url", () => {
  test("round trips every length without padding", () => {
    for (let length = 0; length < 40; length += 1) {
      const bytes = new Uint8Array(length).map((_, index) => (index * 37 + length) & 0xff);
      const text = toBase64Url(bytes);
      expect(text).not.toContain("=");
      expect(fromBase64Url(text)).toEqual(bytes);
    }
  });

  test("matches the standard encoding", () => {
    const bytes = new Uint8Array([251, 255, 0, 1, 2]);
    expect(toBase64Url(bytes)).toBe(Buffer.from(bytes).toString("base64url"));
  });

  test("rejects foreign characters", () => {
    expect(fromBase64Url("ab+/")).toBeNull();
    expect(fromBase64Url("abcde")).toBeNull();
  });
});

describe("frame session scope", () => {
  test("is the matrix api and the frame device, nothing else", () => {
    expect(frameSessionScope(DEVICE_ID)).toBe("urn:matrix:client:api:* urn:matrix:client:device:KZ7M3Q9X2A");
  });

  test("never carries the mas admin scope", () => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const deviceId = deviceIdFrom(crypto.getRandomValues(new Uint8Array(DEVICE_ID_ENTROPY_BYTES)));
      const scope = frameSessionScope(deviceId);
      expect(scope).not.toContain("urn:mas:admin");
      expect(scope.split(" ")).toHaveLength(2);
    }
  });

  test("refuses a device id that could smuggle another scope", () => {
    expect(() => frameSessionScope("ABCDEFGHIJ urn:mas:admin")).toThrow();
    expect(() => frameSessionScope("SHORT")).toThrow();
    expect(() => frameSessionScope("")).toThrow();
  });
});

describe("enroll qr", () => {
  test("round trips", () => {
    const parsed = parseEnrollQr(enrollQrPayload(QR));
    expect(parsed?.deviceId).toBe(DEVICE_ID);
    expect(parsed?.publicKey).toEqual(QR.publicKey);
    expect(parsed?.secret).toEqual(QR.secret);
    expect(parsed?.addresses).toEqual(["192.168.1.23:8790"]);
  });

  test("stays small enough for a readable code", () => {
    expect(enrollQrPayload(QR).length).toBeLessThan(200);
  });

  test("keeps only private lan addresses", () => {
    const raw = JSON.parse(enrollQrPayload(QR));
    raw.a = ["8.8.8.8:443", "10.0.0.4:8790", "evil.example.org:80", "172.20.1.1:8790", "172.32.0.1:1"];
    expect(parseEnrollQr(JSON.stringify(raw))?.addresses).toEqual(["10.0.0.4:8790", "172.20.1.1:8790"]);
  });

  test("rejects a code with no reachable address", () => {
    const raw = JSON.parse(enrollQrPayload(QR));
    raw.a = ["1.1.1.1:80"];
    expect(parseEnrollQr(JSON.stringify(raw))).toBeNull();
  });

  test("ignores a pairing code and garbage", () => {
    expect(parseEnrollQr('{"k":"kazimo-pair","u":"@a:b","c":"K7M2QRVX"}')).toBeNull();
    expect(parseEnrollQr("not json")).toBeNull();
    const raw = JSON.parse(enrollQrPayload(QR));
    raw.pk = "short";
    expect(parseEnrollQr(JSON.stringify(raw))).toBeNull();
  });

  test("lan address check", () => {
    expect(isLanAddress("192.168.0.10:8790")).toBe(true);
    expect(isLanAddress("192.168.0.10")).toBe(false);
    expect(isLanAddress("192.168.0.300:8790")).toBe(false);
    expect(isLanAddress("192.168.0.10:0")).toBe(false);
  });
});

describe("enrollment payload", () => {
  test("accepts a complete payload and trims the homeserver", () => {
    expect(enrollmentPayloadOf({ ...PAYLOAD, homeserver: "https://matrix.example.org/" })).toEqual(PAYLOAD);
  });

  test("defaults the language to none", () => {
    const { lang: _lang, ...withoutLang } = PAYLOAD;
    expect(enrollmentPayloadOf(withoutLang)?.lang).toBeNull();
  });

  test("rejects an unknown language and missing fields", () => {
    expect(enrollmentPayloadOf({ ...PAYLOAD, lang: "pt-BR" })).toBeNull();
    expect(enrollmentPayloadOf({ ...PAYLOAD, accessToken: "" })).toBeNull();
    expect(enrollmentPayloadOf({ ...PAYLOAD, userId: "kazimo" })).toBeNull();
    expect(enrollmentPayloadOf({ ...PAYLOAD, v: 2 })).toBeNull();
  });
});

describe("sealed enrollment", () => {
  test("opens with the frame key and secret", () => {
    const { envelope } = sealEnrollment(QR, PAYLOAD);
    const opened = openEnrollment(keyPair, secret, DEVICE_ID, envelope);
    expect(opened.ok && opened.payload).toEqual(PAYLOAD);
  });

  test("never shows the token in the envelope", () => {
    const { envelope } = sealEnrollment(QR, PAYLOAD);
    expect(JSON.stringify(envelope)).not.toContain("mpt_fixture");
  });

  test("fails with another secret, device or key", () => {
    const { envelope } = sealEnrollment(QR, PAYLOAD);
    expect(openEnrollment(keyPair, new Uint8Array(32), DEVICE_ID, envelope).ok).toBe(false);
    expect(openEnrollment(keyPair, secret, "OTHERDEVICE", envelope).ok).toBe(false);
    expect(openEnrollment(generateKeyPair(), secret, DEVICE_ID, envelope).ok).toBe(false);
  });

  test("refuses a payload for another device", () => {
    const { envelope } = sealEnrollment(QR, { ...PAYLOAD, deviceId: "ANOTHERDEV1" });
    expect(openEnrollment(keyPair, secret, DEVICE_ID, envelope).ok).toBe(false);
  });

  test("tampered envelopes are refused", () => {
    const { envelope } = sealEnrollment(QR, PAYLOAD);
    const flipped = `${envelope.ct.slice(0, -2)}${envelope.ct.endsWith("AA") ? "AB" : "AA"}`;
    expect(openEnrollment(keyPair, secret, DEVICE_ID, { ...envelope, ct: flipped }).ok).toBe(false);
    expect(enrollEnvelopeOf({ enc: 1, ct: "x" })).toBeNull();
  });
});

describe("enroll acknowledgement", () => {
  test("the app verifies the frame's confirmation", () => {
    const { envelope, context: sender } = sealEnrollment(QR, PAYLOAD);
    const opened = openEnrollment(keyPair, secret, DEVICE_ID, envelope);
    if (!opened.ok) throw new Error("expected to open");
    const response = enrollResponseOf({
      status: "enrolled",
      confirm: enrollConfirm(opened.context, "enrolled", PAYLOAD.userId),
    });
    if (!response) throw new Error("expected a response");
    expect(confirmMatches(sender, response, PAYLOAD.userId)).toBe(true);
  });

  test("a forged or swapped status does not verify", () => {
    const { envelope, context: sender } = sealEnrollment(QR, PAYLOAD);
    const opened = openEnrollment(keyPair, secret, DEVICE_ID, envelope);
    if (!opened.ok) throw new Error("expected to open");
    const unreachable = enrollConfirm(opened.context, "unreachable", PAYLOAD.userId);
    expect(confirmMatches(sender, { status: "enrolled", confirm: unreachable }, PAYLOAD.userId)).toBe(false);
    expect(confirmMatches(sender, { status: "enrolled", confirm: null }, PAYLOAD.userId)).toBe(false);
    expect(confirmMatches(sender, { status: "enrolled", confirm: "AAAA" }, PAYLOAD.userId)).toBe(false);
  });

  test("parses only known statuses", () => {
    expect(enrollResponseOf({ status: "enrolled", confirm: "x" })).toEqual({
      status: "enrolled",
      confirm: "x",
    });
    expect(enrollResponseOf({ status: "done" })).toBeNull();
  });
});

describe("device id", () => {
  test("is ten unbiased characters", () => {
    expect(deviceIdFrom(new Uint8Array(20).fill(0))).toBe("AAAAAAAAAA");
    expect(() => deviceIdFrom(new Uint8Array(20).fill(255))).toThrow();
  });
});
