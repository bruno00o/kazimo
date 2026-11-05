import type { KioskToDaemon } from "@kazimo/shared";

export interface VoicePlayback {
  stop(): void;
}

export type StartVoice = (audio: ArrayBuffer, onFinished: () => void) => VoicePlayback;

export interface VoiceSession {
  play(audio: ArrayBuffer): void;
  stop(): boolean;
  acknowledgeStop(): void;
  setCallActive(active: boolean): void;
  resync(): void;
  dispose(): void;
}

export function createVoiceSession(
  send: (message: KioskToDaemon) => void,
  start: StartVoice,
  onPlayingChange: (playing: boolean) => void,
): VoiceSession {
  let current: VoicePlayback | null = null;
  let generation = 0;
  let awaitingStopAck = false;
  let callActive = false;

  const clear = () => {
    generation += 1;
    current?.stop();
    current = null;
  };

  return {
    play(audio) {
      if (awaitingStopAck) return;
      const wasPlaying = current !== null;
      clear();
      const mine = generation;
      if (!wasPlaying) {
        send({ type: "playback-start" });
        onPlayingChange(true);
      }
      current = start(audio, () => {
        if (mine !== generation) return;
        generation += 1;
        current = null;
        send({ type: "playback-end" });
        onPlayingChange(false);
      });
    },
    stop() {
      if (!current) return false;
      clear();
      awaitingStopAck = true;
      send({ type: "voice-stopped" });
      onPlayingChange(false);
      return true;
    },
    acknowledgeStop() {
      awaitingStopAck = false;
    },
    setCallActive(active) {
      if (callActive === active) return;
      callActive = active;
      send({ type: "call-state", active });
    },
    resync() {
      awaitingStopAck = false;
      if (callActive) send({ type: "call-state", active: true });
      if (current) send({ type: "playback-start" });
    },
    dispose() {
      clear();
    },
  };
}
