import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { concatBytes, utf8ToBytes } from "@noble/ciphers/utils.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { expand, extract } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";

const KEM_ID = 0x0020;
const KDF_ID = 0x0001;
const AEAD_ID = 0x0003;
const MODE_PSK = 0x01;
const SECRET_LENGTH = 32;
const KEY_LENGTH = 32;
const NONCE_LENGTH = 12;
const HASH_LENGTH = 32;
const MIN_PSK_LENGTH = 32;
const VERSION_LABEL = utf8ToBytes("HPKE-v1");
const EMPTY = new Uint8Array(0);

const i2osp = (value: number, length: number): Uint8Array => {
  const out = new Uint8Array(length);
  let rest = value;
  for (let index = length - 1; index >= 0; index -= 1) {
    out[index] = rest & 0xff;
    rest = Math.floor(rest / 256);
  }
  return out;
};

const KEM_SUITE = concatBytes(utf8ToBytes("KEM"), i2osp(KEM_ID, 2));
const HPKE_SUITE = concatBytes(utf8ToBytes("HPKE"), i2osp(KEM_ID, 2), i2osp(KDF_ID, 2), i2osp(AEAD_ID, 2));

const labeledExtract = (suite: Uint8Array, salt: Uint8Array, label: string, ikm: Uint8Array) =>
  extract(sha256, concatBytes(VERSION_LABEL, suite, utf8ToBytes(label), ikm), salt);

const labeledExpand = (suite: Uint8Array, prk: Uint8Array, label: string, info: Uint8Array, length: number) =>
  expand(sha256, prk, concatBytes(i2osp(length, 2), VERSION_LABEL, suite, utf8ToBytes(label), info), length);

const extractAndExpand = (dh: Uint8Array, kemContext: Uint8Array) =>
  labeledExpand(
    KEM_SUITE,
    labeledExtract(KEM_SUITE, EMPTY, "eae_prk", dh),
    "shared_secret",
    kemContext,
    SECRET_LENGTH,
  );

export interface HpkeKeyPair {
  readonly secretKey: Uint8Array;
  readonly publicKey: Uint8Array;
}

export const deriveKeyPair = (ikm: Uint8Array): HpkeKeyPair => {
  const prk = labeledExtract(KEM_SUITE, EMPTY, "dkp_prk", ikm);
  const secretKey = labeledExpand(KEM_SUITE, prk, "sk", EMPTY, SECRET_LENGTH);
  return { secretKey, publicKey: x25519.getPublicKey(secretKey) };
};

export const generateKeyPair = (): HpkeKeyPair => {
  const { secretKey, publicKey } = x25519.keygen();
  return { secretKey, publicKey };
};

export interface PskInput {
  readonly psk: Uint8Array;
  readonly pskId: Uint8Array;
  readonly info: Uint8Array;
}

export interface HpkeContext {
  readonly key: Uint8Array;
  readonly baseNonce: Uint8Array;
  readonly exporterSecret: Uint8Array;
}

const keySchedule = (sharedSecret: Uint8Array, { psk, pskId, info }: PskInput): HpkeContext => {
  if (psk.length < MIN_PSK_LENGTH) throw new Error("psk too short");
  if (pskId.length === 0) throw new Error("psk id missing");
  const context = concatBytes(
    new Uint8Array([MODE_PSK]),
    labeledExtract(HPKE_SUITE, EMPTY, "psk_id_hash", pskId),
    labeledExtract(HPKE_SUITE, EMPTY, "info_hash", info),
  );
  const secret = labeledExtract(HPKE_SUITE, sharedSecret, "secret", psk);
  return {
    key: labeledExpand(HPKE_SUITE, secret, "key", context, KEY_LENGTH),
    baseNonce: labeledExpand(HPKE_SUITE, secret, "base_nonce", context, NONCE_LENGTH),
    exporterSecret: labeledExpand(HPKE_SUITE, secret, "exp", context, HASH_LENGTH),
  };
};

export const nonceFor = (baseNonce: Uint8Array, sequence: number): Uint8Array => {
  const counter = i2osp(sequence, NONCE_LENGTH);
  return baseNonce.map((byte, index) => byte ^ (counter[index] ?? 0));
};

export const setupSender = (
  recipientPublicKey: Uint8Array,
  input: PskInput,
  ephemeral: HpkeKeyPair = generateKeyPair(),
): { enc: Uint8Array; context: HpkeContext } => {
  const dh = x25519.getSharedSecret(ephemeral.secretKey, recipientPublicKey);
  const enc = ephemeral.publicKey;
  const sharedSecret = extractAndExpand(dh, concatBytes(enc, recipientPublicKey));
  return { enc, context: keySchedule(sharedSecret, input) };
};

export const setupRecipient = (enc: Uint8Array, recipient: HpkeKeyPair, input: PskInput): HpkeContext => {
  const dh = x25519.getSharedSecret(recipient.secretKey, enc);
  const sharedSecret = extractAndExpand(dh, concatBytes(enc, recipient.publicKey));
  return keySchedule(sharedSecret, input);
};

export const sealWith = (context: HpkeContext, sequence: number, aad: Uint8Array, plaintext: Uint8Array) =>
  chacha20poly1305(context.key, nonceFor(context.baseNonce, sequence), aad).encrypt(plaintext);

export const openWith = (context: HpkeContext, sequence: number, aad: Uint8Array, ciphertext: Uint8Array) =>
  chacha20poly1305(context.key, nonceFor(context.baseNonce, sequence), aad).decrypt(ciphertext);

export const exportSecret = (context: HpkeContext, exporterContext: Uint8Array, length: number) =>
  labeledExpand(HPKE_SUITE, context.exporterSecret, "sec", exporterContext, length);
