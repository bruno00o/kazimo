const C4 = 261.63;
const E4 = 329.63;
const G4 = 392;
const A4 = 440;
const C5 = 523.25;
const D5 = 587.33;
const E5 = 659.25;
const G5 = 783.99;

const decibels = (db: number) => 10 ** (db / 20);

const RING_BOOST = decibels(11);
const EARCON_BOOST = decibels(6);

const RING_INTERVAL_MS = 2600;
const RING_CUT_S = 0.05;
const RING_RELEASE_MS = 200;
const THINK_INTERVAL_MS = 1300;
const CALLING_INTERVAL_MS = 4000;

export const HARMONICS: ReadonlyArray<readonly [number, number]> = [
  [1, 1],
  [2, 0.18],
  [3, 0.06],
];

export interface Note {
  frequency: number;
  delayS: number;
  durationS: number;
  peak: number;
}

const note = (frequency: number, delayS: number, durationS: number, peak: number): Note => ({
  frequency,
  delayS,
  durationS,
  peak,
});

export const RING_MOTIF: readonly Note[] = [
  note(G4, 0, 1.4, 0.1 * RING_BOOST),
  note(C5, 0.4, 1.6, 0.1 * RING_BOOST),
];
export const CALLING_MOTIF: readonly Note[] = [
  note(A4, 0, 0.9, 0.06 * EARCON_BOOST),
  note(A4, 0.7, 1.1, 0.06 * EARCON_BOOST),
];
export const CONNECTED_MOTIF: readonly Note[] = [
  note(C5, 0, 0.5, 0.08 * EARCON_BOOST),
  note(E5, 0.16, 0.7, 0.08 * EARCON_BOOST),
];
export const ENDED_MOTIF: readonly Note[] = [
  note(E5, 0, 0.5, 0.08 * EARCON_BOOST),
  note(C5, 0.16, 0.8, 0.08 * EARCON_BOOST),
];
export const MESSAGE_MOTIF: readonly Note[] = [
  note(G5, 0, 1.2, 0.07 * EARCON_BOOST),
  note(D5, 0.12, 1.6, 0.05 * EARCON_BOOST),
];
export const WAKE_MOTIF: readonly Note[] = [
  note(E5, 0, 0.3, 0.07 * EARCON_BOOST),
  note(G5, 0.1, 0.4, 0.07 * EARCON_BOOST),
];
export const THINK_MOTIF: readonly Note[] = [note(C4, 0, 0.55, 0.035), note(E4, 0.28, 0.6, 0.028)];

let context: AudioContext | null = null;
let ringTimer: ReturnType<typeof setInterval> | null = null;
let ringBus: GainNode | null = null;
let thinkTimer: ReturnType<typeof setInterval> | null = null;
let callingTimer: ReturnType<typeof setInterval> | null = null;

const audio = (): AudioContext => {
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume().catch(() => {});
  return context;
};

const playNote = ({ frequency, delayS, durationS, peak }: Note, output: AudioNode) => {
  const ctx = audio();
  const start = ctx.currentTime + delayS;
  for (const [ratio, level] of HARMONICS) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = frequency * ratio;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak * level, start + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationS);
    osc.connect(gain).connect(output);
    osc.start(start);
    osc.stop(start + durationS + 0.1);
  }
};

const playMotif = (motif: readonly Note[], output: AudioNode = audio().destination) => {
  for (const entry of motif) playNote(entry, output);
};

export const startRinging = () => {
  if (ringTimer) return;
  const ctx = audio();
  const bus = ctx.createGain();
  bus.connect(ctx.destination);
  ringBus = bus;
  playMotif(RING_MOTIF, bus);
  ringTimer = setInterval(() => playMotif(RING_MOTIF, bus), RING_INTERVAL_MS);
};

export const stopRinging = () => {
  if (!ringTimer) return;
  clearInterval(ringTimer);
  ringTimer = null;
  const bus = ringBus;
  ringBus = null;
  if (!bus) return;
  const now = audio().currentTime;
  bus.gain.setValueAtTime(1, now);
  bus.gain.linearRampToValueAtTime(0, now + RING_CUT_S);
  setTimeout(() => bus.disconnect(), RING_RELEASE_MS);
};

export const playConnected = () => playMotif(CONNECTED_MOTIF);

export const playEnded = () => playMotif(ENDED_MOTIF);

export const playMessage = () => playMotif(MESSAGE_MOTIF);

export const playWake = () => playMotif(WAKE_MOTIF);

const thinkMotif = () => playMotif(THINK_MOTIF);

export const startThinking = () => {
  if (thinkTimer) return;
  thinkMotif();
  thinkTimer = setInterval(thinkMotif, THINK_INTERVAL_MS);
};

export const stopThinking = () => {
  if (!thinkTimer) return;
  clearInterval(thinkTimer);
  thinkTimer = null;
};

const callingMotif = () => playMotif(CALLING_MOTIF);

export const startCalling = () => {
  if (callingTimer) return;
  callingTimer = setInterval(callingMotif, CALLING_INTERVAL_MS);
  callingMotif();
};

export const stopCalling = () => {
  if (!callingTimer) return;
  clearInterval(callingTimer);
  callingTimer = null;
};
