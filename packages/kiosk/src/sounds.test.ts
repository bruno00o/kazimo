import { describe, expect, test } from "bun:test";
import {
  CALLING_MOTIF,
  CONNECTED_MOTIF,
  ENDED_MOTIF,
  HARMONICS,
  MESSAGE_MOTIF,
  type Note,
  RING_MOTIF,
  THINK_MOTIF,
  WAKE_MOTIF,
} from "./sounds";

const SAMPLE_RATE = 48_000;
const ATTACK_S = 0.04;
const RELEASE_FLOOR = 0.0001;
const CREST_LIMIT = 10 ** (-6 / 20);
const RING_PERIOD_S = 2.6;

const envelope = ({ durationS, peak }: Note, at: number) => {
  if (at < 0 || at > durationS) return 0;
  if (at < ATTACK_S) return (peak * at) / ATTACK_S;
  return peak * (RELEASE_FLOOR / peak) ** ((at - ATTACK_S) / (durationS - ATTACK_S));
};

const crestOf = (notes: readonly Note[]) => {
  const end = Math.max(...notes.map((entry) => entry.delayS + entry.durationS));
  let crest = 0;
  for (let index = 0; index < end * SAMPLE_RATE; index++) {
    const time = index / SAMPLE_RATE;
    let sample = 0;
    for (const entry of notes) {
      const at = time - entry.delayS;
      const level = envelope(entry, at);
      if (level === 0) continue;
      for (const [ratio, weight] of HARMONICS) {
        sample += level * weight * Math.sin(2 * Math.PI * entry.frequency * ratio * at);
      }
    }
    crest = Math.max(crest, Math.abs(sample));
  }
  return crest;
};

const peakOf = (motif: readonly Note[]) => Math.max(...motif.map((entry) => entry.peak));

describe("sound levels", () => {
  test("the ring is 11 dB up and the earcons 6 dB up from their former peaks", () => {
    expect(20 * Math.log10(peakOf(RING_MOTIF) / 0.1)).toBeCloseTo(11, 5);
    expect(20 * Math.log10(peakOf(CONNECTED_MOTIF) / 0.08)).toBeCloseTo(6, 5);
    expect(20 * Math.log10(peakOf(ENDED_MOTIF) / 0.08)).toBeCloseTo(6, 5);
    expect(20 * Math.log10(peakOf(MESSAGE_MOTIF) / 0.07)).toBeCloseTo(6, 5);
    expect(20 * Math.log10(peakOf(WAKE_MOTIF) / 0.07)).toBeCloseTo(6, 5);
  });

  test("the thinking motif stays discreet", () => {
    expect(peakOf(THINK_MOTIF)).toBe(0.035);
    expect(crestOf(THINK_MOTIF)).toBeLessThan(0.05);
  });

  test("every motif crests under -6 dBFS, including two rings back to back", () => {
    const ringTwice = [...RING_MOTIF, ...RING_MOTIF.map((n) => ({ ...n, delayS: n.delayS + RING_PERIOD_S }))];
    const motifs = [CALLING_MOTIF, CONNECTED_MOTIF, ENDED_MOTIF, MESSAGE_MOTIF, WAKE_MOTIF, THINK_MOTIF];
    for (const motif of [ringTwice, ...motifs]) {
      expect(crestOf(motif)).toBeLessThan(CREST_LIMIT);
    }
  });
});
