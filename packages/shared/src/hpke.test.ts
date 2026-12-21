import { describe, expect, test } from "bun:test";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/ciphers/utils.js";
import {
  deriveKeyPair,
  exportSecret,
  generateKeyPair,
  nonceFor,
  openWith,
  sealWith,
  setupRecipient,
  setupSender,
} from "./hpke";

const hex = (value: string) => hexToBytes(value.replace(/\s+/g, ""));

const RFC9180_A22 = {
  info: hex("4f6465206f6e2061204772656369616e2055726e"),
  ikmE: hex("35706a0b09fb26fb45c39c2f5079c709c7cf98e43afa973f14d88ece7e29c2e3"),
  pkEm: "2261299c3f40a9afc133b969a97f05e95be2c514e54f3de26cbe5644ac735b04",
  skEm: "0c35fdf49df7aa01cd330049332c40411ebba36e0c718ebc3edf5845795f6321",
  ikmR: hex("26b923eade72941c8a85b09986cdfa3f1296852261adedc52d58d2930269812b"),
  pkRm: "13640af826b722fc04feaa4de2f28fbd5ecc03623b317834e7ff4120dbe73062",
  skRm: "77d114e0212be51cb1d76fa99dd41cfd4d0166b08caa09074430a6c59ef17879",
  psk: hex("0247fd33b913760fa1fa51e1892d9f307fbe65eb171e8132c2af18555a738b82"),
  pskId: hex("456e6e796e20447572696e206172616e204d6f726961"),
  key: "600d2fdb0313a7e5c86a9ce9221cd95bed069862421744cfb4ab9d7203a9c019",
  baseNonce: "112e0465562045b7368653e7",
  exporterSecret: "73b506dc8b6b4269027f80b0362def5cbb57ee50eed0c2873dac9181f453c5ac",
  pt: hex("4265617574792069732074727574682c20747275746820626561757479"),
  encryptions: [
    {
      sequence: 0,
      aad: "436f756e742d30",
      nonce: "112e0465562045b7368653e7",
      ct: "4a177f9c0d6f15cfdf533fb65bf84aecdc6ab16b8b85b4cf65a370e07fc1d78d28fb073214525276f4a89608ff",
    },
    {
      sequence: 1,
      aad: "436f756e742d31",
      nonce: "112e0465562045b7368653e6",
      ct: "5c3cabae2f0b3e124d8d864c116fd8f20f3f56fda988c3573b40b09997fd6c769e77c8eda6cda4f947f5b704a8",
    },
    {
      sequence: 255,
      aad: "436f756e742d323535",
      nonce: "112e0465562045b736865318",
      ct: "2414d0788e4bc39a59a26d7bd5d78e111c317d44c37bd5a4c2a1235f2ddc2085c487d406490e75210c958724a7",
    },
    {
      sequence: 256,
      aad: "436f756e742d323536",
      nonce: "112e0465562045b7368652e7",
      ct: "c567ae1c3f0f75abe1dd9e4532b422600ed4a6e5b9484dafb1e43ab9f5fd662b28c00e2e81d3cde955dae7e218",
    },
  ],
  exports: [
    { context: "", value: "813c1bfc516c99076ae0f466671f0ba5ff244a41699f7b2417e4c59d46d39f40" },
    { context: "00", value: "2745cf3d5bb65c333658732954ee7af49eb895ce77f8022873a62a13c94cb4e1" },
    {
      context: "54657374436f6e74657874",
      value: "ad40e3ae14f21c99bfdebc20ae14ab86f4ca2dc9a4799d200f43a25f99fa78ae",
    },
  ],
};

const input = { psk: RFC9180_A22.psk, pskId: RFC9180_A22.pskId, info: RFC9180_A22.info };

describe("hpke psk mode against RFC 9180 A.2.2", () => {
  test("derives the ephemeral and recipient key pairs", () => {
    const ephemeral = deriveKeyPair(RFC9180_A22.ikmE);
    const recipient = deriveKeyPair(RFC9180_A22.ikmR);
    expect(bytesToHex(ephemeral.secretKey)).toBe(RFC9180_A22.skEm);
    expect(bytesToHex(ephemeral.publicKey)).toBe(RFC9180_A22.pkEm);
    expect(bytesToHex(recipient.secretKey)).toBe(RFC9180_A22.skRm);
    expect(bytesToHex(recipient.publicKey)).toBe(RFC9180_A22.pkRm);
  });

  test("schedules the same key, nonce and exporter secret on both sides", () => {
    const recipient = deriveKeyPair(RFC9180_A22.ikmR);
    const { enc, context } = setupSender(recipient.publicKey, input, deriveKeyPair(RFC9180_A22.ikmE));
    expect(bytesToHex(enc)).toBe(RFC9180_A22.pkEm);
    expect(bytesToHex(context.key)).toBe(RFC9180_A22.key);
    expect(bytesToHex(context.baseNonce)).toBe(RFC9180_A22.baseNonce);
    expect(bytesToHex(context.exporterSecret)).toBe(RFC9180_A22.exporterSecret);
    const opened = setupRecipient(enc, recipient, input);
    expect(bytesToHex(opened.key)).toBe(RFC9180_A22.key);
  });

  test("seals and opens every listed sequence", () => {
    const recipient = deriveKeyPair(RFC9180_A22.ikmR);
    const { enc, context } = setupSender(recipient.publicKey, input, deriveKeyPair(RFC9180_A22.ikmE));
    const opened = setupRecipient(enc, recipient, input);
    for (const vector of RFC9180_A22.encryptions) {
      expect(bytesToHex(nonceFor(context.baseNonce, vector.sequence))).toBe(vector.nonce);
      const ct = sealWith(context, vector.sequence, hex(vector.aad), RFC9180_A22.pt);
      expect(bytesToHex(ct)).toBe(vector.ct);
      expect(bytesToHex(openWith(opened, vector.sequence, hex(vector.aad), ct))).toBe(
        bytesToHex(RFC9180_A22.pt),
      );
    }
  });

  test("exports the listed values", () => {
    const recipient = deriveKeyPair(RFC9180_A22.ikmR);
    const { context } = setupSender(recipient.publicKey, input, deriveKeyPair(RFC9180_A22.ikmE));
    for (const vector of RFC9180_A22.exports) {
      expect(bytesToHex(exportSecret(context, hex(vector.context), 32))).toBe(vector.value);
    }
  });
});

describe("hpke misuse", () => {
  const psk = new Uint8Array(32).fill(7);

  test("refuses a short psk", () => {
    const recipient = generateKeyPair();
    expect(() =>
      setupSender(recipient.publicKey, { psk: new Uint8Array(16), pskId: psk, info: psk }),
    ).toThrow();
  });

  test("a wrong psk cannot open the message", () => {
    const recipient = generateKeyPair();
    const aad = utf8ToBytes("aad");
    const { enc, context } = setupSender(recipient.publicKey, { psk, pskId: psk, info: psk });
    const ct = sealWith(context, 0, aad, utf8ToBytes("hello"));
    const wrong = setupRecipient(enc, recipient, { psk: new Uint8Array(32).fill(8), pskId: psk, info: psk });
    expect(() => openWith(wrong, 0, aad, ct)).toThrow();
  });
});
