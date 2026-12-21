import { createEnvelope, rmsOf, syntheticLevel } from "./envelope";
import { SILENT, type SunLevel } from "./sun";

const ANALYSER_SIZE = 1024;

export type VoiceMeterSource = "envelope" | "simple";

export interface VoiceMeter {
  attach(element: HTMLAudioElement): () => void;
  level(now: number): SunLevel;
  source(): VoiceMeterSource | null;
}

let context: AudioContext | null = null;

const runningContext = (): AudioContext | null => {
  try {
    context ??= new AudioContext();
  } catch {
    return null;
  }
  if (context.state === "suspended") void context.resume().catch(() => {});
  return context.state === "running" ? context : null;
};

function createVoiceMeter(): VoiceMeter {
  const envelope = createEnvelope();
  const samples = new Float32Array(ANALYSER_SIZE);
  let analyser: AnalyserNode | null = null;
  let playingSince: number | null = null;
  let sampledAt = 0;

  const tap = (element: HTMLAudioElement): (() => void) | null => {
    const audio = runningContext();
    if (!audio) return null;
    try {
      const input = audio.createMediaElementSource(element);
      const meter = audio.createAnalyser();
      meter.fftSize = ANALYSER_SIZE;
      input.connect(meter);
      meter.connect(audio.destination);
      analyser = meter;
      return () => {
        input.disconnect();
        meter.disconnect();
      };
    } catch {
      return null;
    }
  };

  return {
    attach(element) {
      envelope.reset();
      playingSince = performance.now();
      sampledAt = playingSince;
      analyser = null;
      const untap = tap(element);
      return () => {
        untap?.();
        analyser = null;
        playingSince = null;
      };
    },
    level(now) {
      if (playingSince === null) return SILENT;
      if (!analyser) return syntheticLevel((now - playingSince) / 1000);
      analyser.getFloatTimeDomainData(samples);
      const dt = now - sampledAt;
      sampledAt = now;
      return envelope.step(rmsOf(samples), dt);
    },
    source() {
      if (playingSince === null) return null;
      return analyser ? "envelope" : "simple";
    },
  };
}

export const voiceMeter = createVoiceMeter();
