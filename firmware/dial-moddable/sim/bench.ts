import type { PocoPrototype } from "commodetto/Poco";
import { DialApp } from "app";
import { EMPTY_LABELS, parseCommand, type Style } from "protocol";
import type { Animation, Cue } from "scenes";
import { DialView, type Frame } from "view";

const LOOP_MS = 2;
const STATIC_REPEAT = 40;
const PAINT_REPEAT = 400;
const SCRIPT_REPEAT = 8;
const STYLE: Style = "rows";

interface Area {
  readonly width: number;
  readonly height: number;
}

export interface ScriptCost {
  readonly id: string;
  readonly durationMs: number;
  readonly hostMs: number;
  readonly renders: number;
  readonly pixels: number;
  readonly largest: number;
}

export interface BenchResult {
  readonly fullFrameHostMs: number;
  readonly paintHostMs: number;
  readonly staticFrames: number;
  readonly scripts: readonly ScriptCost[];
}

class CountingView extends DialView {
  renders = 0;
  pixels = 0;
  largest = 0;

  draw(...args: Parameters<DialView["draw"]>) {
    const area: Area = args[2] ?? { width: 240, height: 240 };
    const size = area.width * area.height;
    this.renders += 1;
    this.pixels += size;
    this.largest = Math.max(this.largest, size);
    super.draw(...args);
  }
}

const frameOf = (line: string): Frame => {
  const command = parseCommand(line);
  return {
    style: STYLE,
    labels: command?.t === "labels" ? command.labels : EMPTY_LABELS,
    listening: { state: "off", remaining: 0 },
    volume: null,
  };
};

const play = (poco: PocoPrototype, view: CountingView, script: Animation) => {
  let clock = 0;
  const app = new DialApp(view, poco, { send() {}, now: () => clock, micros: () => clock * 1000, memory: () => [0, 0, 0], screen() {} }, STYLE);
  app.start();
  let next = 0;
  for (clock = 0; clock <= script.until; clock += LOOP_MS) {
    while (next < script.cues.length && script.cues[next].at <= clock) {
      const cue: Cue = script.cues[next++];
      if (cue.line) app.receive(cue.line, clock);
      if (cue.wheel) app.wheel(cue.wheel);
      if (cue.button) {
        app.button(cue.button, "press");
        app.button(cue.button, "release");
      }
    }
    app.tick(clock);
  }
};

export const runBench = (poco: PocoPrototype, lines: readonly string[], scripts: readonly Animation[]): BenchResult => {
  const still = new DialView(poco);
  const frames = lines.map(frameOf);
  for (const frame of frames) still.draw(poco, frame);
  const started = Date.now();
  for (let round = 0; round < STATIC_REPEAT; round++) for (const frame of frames) still.draw(poco, frame);
  const fullFrameHostMs = (Date.now() - started) / (STATIC_REPEAT * frames.length);
  const painting = Date.now();
  for (const frame of frames) for (let round = 0; round < PAINT_REPEAT; round++) still.draw(poco, frame);
  const paintHostMs = (Date.now() - painting) / (PAINT_REPEAT * frames.length);
  const costs = scripts.map((script) => {
    const view = new CountingView(poco);
    play(poco, view, script);
    const counted = { renders: view.renders, pixels: view.pixels, largest: view.largest };
    const begin = Date.now();
    for (let round = 0; round < SCRIPT_REPEAT; round++) play(poco, new CountingView(poco), script);
    return { id: script.id, durationMs: script.until, hostMs: (Date.now() - begin) / SCRIPT_REPEAT, ...counted };
  });
  return { fullFrameHostMs, paintHostMs, staticFrames: frames.length, scripts: costs };
};
