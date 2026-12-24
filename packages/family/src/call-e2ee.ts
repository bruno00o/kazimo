import { RNE2EEManager, type RNKeyProvider } from "@livekit/react-native";
import {
  RTCFrameCryptorFactory,
  RTCKeyDerivationAlgorithm,
  type RTCKeyProvider,
} from "@livekit/react-native-webrtc";
import type { Room, RoomOptions } from "livekit-client";
import { RoomEvent } from "livekit-client";
import type { MediaSession } from "./call-keys";
import { silenceUntilSealed } from "./call-seal";

const RATCHET_SALT = "LKFrameEncryptionKey";
const RATCHET_WINDOW_SIZE = 10;
const KEY_RING_SIZE = 256;
const FAILURE_TOLERANCE = -1;

const LOG = "[e2ee]";

class MediaKeyProvider {
  private readonly native: RTCKeyProvider;
  private readonly latestIndex = new Map<string, number>();

  constructor() {
    this.native = RTCFrameCryptorFactory.createDefaultKeyProvider({
      sharedKey: false,
      ratchetSalt: RATCHET_SALT,
      ratchetWindowSize: RATCHET_WINDOW_SIZE,
      failureTolerance: FAILURE_TOLERANCE,
      keyRingSize: KEY_RING_SIZE,
      discardFrameWhenCryptorNotReady: false,
      keyDerivationAlgorithm: RTCKeyDerivationAlgorithm.HKDF,
    });
  }

  get rtcKeyProvider(): RTCKeyProvider {
    return this.native;
  }

  getLatestKeyIndex(participantId: string): number {
    return this.latestIndex.get(participantId) ?? 0;
  }

  async setKey(participantId: string, key: Uint8Array, keyIndex: number): Promise<void> {
    this.latestIndex.set(participantId, keyIndex);
    await this.native.setKey(participantId, key, keyIndex);
  }

  async setSifTrailer(trailer: Uint8Array): Promise<void> {
    await this.native.setSifTrailer(trailer);
  }

  async dispose(): Promise<void> {
    await this.native.dispose();
  }
}

export type MediaEncryption = {
  roomOptions: RoomOptions;
  sessionFor: (room: Room) => MediaSession;
  protect: (room: Room, onUnsealed: () => void) => () => void;
  dispose: () => void;
};

const cryptorsOf = (manager: RNE2EEManager): RNE2EEManager["frameCryptors"] =>
  Reflect.get(manager, "frameCryptors");

export const createMediaEncryption = (): MediaEncryption => {
  const keyProvider = new MediaKeyProvider();
  const e2eeManager = new RNE2EEManager(keyProvider as unknown as RNKeyProvider, false);

  return {
    roomOptions: { e2ee: { e2eeManager } },
    sessionFor: (room) => ({
      localIdentity: () => room.localParticipant.identity,
      remoteIdentities: () => [...room.remoteParticipants.keys()],
      watchRemotes: (onJoin) => {
        const handler = (participant: { identity: string }) => onJoin(participant.identity);
        room.on(RoomEvent.ParticipantConnected, handler);
        return () => {
          room.off(RoomEvent.ParticipantConnected, handler);
        };
      },
      applyKey: (identity, key, index) => keyProvider.setKey(identity, key, index),
      encryptOutgoing: async () => {
        await room.setE2EEEnabled(true);
        if (!room.isE2EEEnabled || !room.localParticipant.isE2EEEnabled) throw new Error("e2ee not enabled");
      },
    }),
    protect: (room, onUnsealed) => {
      void room.setE2EEEnabled(true).catch(onUnsealed);
      return silenceUntilSealed(
        room.localParticipant,
        ({ isEncrypted, trackSid }) => isEncrypted && cryptorsOf(e2eeManager).has(trackSid),
        onUnsealed,
      );
    },
    dispose: () => {
      void keyProvider.dispose().catch((error) => console.log(`${LOG} key provider dispose failed`, error));
    },
  };
};
