import { beforeEach, describe, expect, mock, test } from "bun:test";
import { ParticipantEvent, Room, RoomEvent } from "livekit-client";

let log: string[] = [];

const cryptorFor = () => {
  log.push("cryptor attached");
  return {
    setEnabled: async (enabled: boolean) => {
      log.push(`cryptor enabled ${enabled}`);
    },
    setKeyIndex: async () => undefined,
    dispose: async () => undefined,
  };
};

const webrtc = {
  RTCDataPacketCryptorFactory: {},
  RTCFrameCryptorAlgorithm: { kAesGcm: 0 },
  RTCKeyDerivationAlgorithm: { HKDF: 1 },
  RTCRtpReceiver: class {},
  RTCFrameCryptorFactory: {
    createDefaultKeyProvider: () => ({
      setKey: async (identity: string, _key: Uint8Array, index: number) => {
        log.push(`key ${identity} ${index}`);
      },
      dispose: async () => undefined,
    }),
    createFrameCryptorForRtpSender: cryptorFor,
    createFrameCryptorForRtpReceiver: cryptorFor,
  },
};

mock.module("@livekit/react-native-webrtc", () => webrtc);

const LIVEKIT_MANAGER = `${import.meta.dir}/../node_modules/@livekit/react-native/src/e2ee/RNE2EEManager.ts`;
const { default: RNE2EEManager } = await import(LIVEKIT_MANAGER);
mock.module("@livekit/react-native", () => ({ RNE2EEManager }));

const { createMediaEncryption } = await import("./call-e2ee");

const ME = "@ana:kazimo.test:PHONE";

const harness = () => {
  const encryption = createMediaEncryption();
  const room = new Room(encryption.roomOptions);
  const unsealed: string[] = [];
  const stop = encryption.protect(room, () => unsealed.push("unsealed"));
  const signalConnected = () => {
    room.localParticipant.identity = ME;
    room.emit(RoomEvent.SignalConnected);
  };
  const track = (isMuted = false) => {
    let enabled = true;
    const mediaStreamTrack = {
      get enabled() {
        return enabled;
      },
      set enabled(next: boolean) {
        enabled = next;
        log.push(`track enabled ${next}`);
      },
    };
    return { mediaStreamTrack, isMuted, sender: { id: "sender" } };
  };
  const sender = (local: ReturnType<typeof track>) =>
    room.localParticipant.emit(ParticipantEvent.LocalSenderCreated, local.sender as never, local as never);
  const published = (local: ReturnType<typeof track>, isEncrypted = true) =>
    room.localParticipant.emit(ParticipantEvent.LocalTrackPublished, {
      isEncrypted,
      trackSid: "TR_1",
      track: local,
    } as never);
  return { encryption, room, unsealed, stop, signalConnected, track, sender, published };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  log = [];
});

describe("createMediaEncryption with the installed livekit manager", () => {
  test("every track is declared encrypted from before the connection", async () => {
    const { room, signalConnected } = harness();
    await settle();
    expect(room.localParticipant.isE2EEEnabled).toBe(true);
    signalConnected();
    expect(room.isE2EEEnabled).toBe(true);
  });

  test("a track stays silent from its sender until its cryptor runs", () => {
    const { track, sender, published, unsealed } = harness();
    const microphone = track();
    sender(microphone);
    expect(log).toEqual(["track enabled false"]);
    published(microphone);
    expect(log).toEqual([
      "track enabled false",
      "cryptor attached",
      "cryptor enabled true",
      "track enabled true",
    ]);
    expect(unsealed).toEqual([]);
  });

  test("a track published in clear stays silent and ends the call", () => {
    const { track, sender, published, unsealed } = harness();
    const microphone = track();
    sender(microphone);
    published(microphone, false);
    expect(microphone.mediaStreamTrack.enabled).toBe(false);
    expect(unsealed).toEqual(["unsealed"]);
  });

  test("a track muted meanwhile is not switched back on", () => {
    const { track, sender, published } = harness();
    const microphone = track(true);
    sender(microphone);
    published(microphone);
    expect(microphone.mediaStreamTrack.enabled).toBe(false);
  });

  test("sealing refuses to go on when the room did not turn encryption on", async () => {
    const { encryption, room } = harness();
    await expect(encryption.sessionFor(room).encryptOutgoing()).rejects.toThrow("e2ee not enabled");
  });

  test("sealing passes once the room is connected and encrypted", async () => {
    const { encryption, room, signalConnected } = harness();
    await settle();
    signalConnected();
    await encryption.sessionFor(room).encryptOutgoing();
    expect(room.isE2EEEnabled).toBe(true);
  });
});
