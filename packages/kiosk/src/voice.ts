import type { KioskToDaemon } from "@kazimo/shared";

export interface VoicePlayback {
  stop(): void;
}

export type StartVoice = (audio: ArrayBuffer, onFinished: () => void) => VoicePlayback;

export interface VoiceSession {
  play(audio: ArrayBuffer): void;
  setCallActive(active: boolean): void;
  resync(): void;
  dispose(): void;
}

export function createVoiceSession(send: (message: KioskToDaemon) => void, start: StartVoice): VoiceSession {
  let current: VoicePlayback | null = null;
  let generation = 0;
  let callActive = false;

  const clear = () => {
    generation += 1;
    current?.stop();
    current = null;
  };

  return {
    play(audio) {
      const wasPlaying = current !== null;
      clear();
      const mine = generation;
      if (!wasPlaying) {
        send({ type: "playback-start" });
      }
      current = start(audio, () => {
        if (mine !== generation) return;
        generation += 1;
        current = null;
        send({ type: "playback-end" });
      });
    },
    setCallActive(active) {
      if (callActive === active) return;
      callActive = active;
      send({ type: "call-state", active });
    },
    resync() {
      if (callActive) send({ type: "call-state", active: true });
      if (current) send({ type: "playback-start" });
    },
    dispose() {
      clear();
    },
  };
}
