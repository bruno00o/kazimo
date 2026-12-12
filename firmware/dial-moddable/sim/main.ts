import Bitmap from "commodetto/Bitmap";
import BufferOut from "commodetto/BufferOut";
import Poco, { type PocoPrototype } from "commodetto/Poco";
import { File } from "file";
import config from "mc/config";
import Timer from "timer";
import { DialApp } from "app";
import { runBench } from "bench";
import { EMPTY_LABELS, type ListenState, parseCommand, STYLES, type Style } from "protocol";
import { ANIMATIONS, type Animation, CHECKS, SCENES, type Scene } from "scenes";
import { DialView, type Frame, PALETTE, SCREEN_SIZE } from "view";

const STRIP_LINES = 16;
const DISPLAY_LIST_BYTES = 6144;
const LIVE_INTERVAL_MS = 1500;
const LOOP_MS = 2;
const BENCH_PREFIX = "marinha-marinha-";

const styleOf = (value: string): Style => STYLES.find((style) => style === value) ?? "parity";

const frameOf = (scene: Scene): Frame => {
  const command = parseCommand(scene.line);
  const labels = command?.t === "labels" ? command.labels : EMPTY_LABELS;
  const state = (scene.listen?.s ?? "off") as ListenState;
  return {
    style: styleOf(scene.style),
    labels,
    listening: { state, remaining: scene.listen?.remaining ?? 0 },
    volume: scene.volume ? { level: scene.volume.v, max: scene.volume.max } : null,
    cover: scene.cover ?? null,
  };
};

const frames = SCENES.map(frameOf);
const outDirectory = (config as { shots?: string }).shots;

const write = (name: string, data: ArrayBuffer | string) => {
  const file = new File(`${outDirectory}/${name}`, true);
  file.write(data);
  file.close();
};

const record = (poco: PocoPrototype, animation: Animation, save: (name: string) => void) => {
  let clock = 0;
  const app = new DialApp(new DialView(poco), poco, { send() {}, now: () => clock, micros: () => clock * 1000, memory: () => [0, 0, 0], screen() {} }, styleOf(animation.style));
  app.start();
  let next = 0;
  let shot = 0;
  for (clock = 0; clock <= animation.until; clock += LOOP_MS) {
    while (next < animation.cues.length && animation.cues[next].at <= clock) {
      const cue = animation.cues[next++];
      if (cue.line) app.receive(cue.line, clock);
      if (cue.wheel) app.wheel(cue.wheel);
      if (cue.button) {
        app.button(cue.button, "press");
        app.button(cue.button, "release");
      }
    }
    app.tick(clock);
    if (clock >= animation.from && (clock - animation.from) % animation.every === 0) {
      save(`${animation.id}-${String(shot).padStart(3, "0")}`);
      shot += 1;
    }
  }
};

if (outDirectory) {
  const pixels = new ArrayBuffer(SCREEN_SIZE * SCREEN_SIZE * 2);
  const target = new BufferOut({ width: SCREEN_SIZE, height: SCREEN_SIZE, pixelFormat: Bitmap.RGB565LE, buffer: pixels });
  const offscreen = new Poco(target as never, { displayListLength: DISPLAY_LIST_BYTES, pixels: SCREEN_SIZE * STRIP_LINES });
  const marinha = new DialView(offscreen);
  const night = new DialView(offscreen, PALETTE.night);
  const save = (name: string) => write(`${name}.rgb565`, pixels);
  SCENES.forEach((scene, index) => {
    (scene.ground === "night" ? night : marinha).draw(offscreen, frames[index]);
    save(scene.id);
  });
  for (const animation of [...ANIMATIONS, ...CHECKS]) record(offscreen, animation, save);
  const lines = SCENES.filter((scene) => scene.id.startsWith(BENCH_PREFIX)).map((scene) => scene.line);
  write("bench.json", JSON.stringify(runBench(offscreen, lines, ANIMATIONS)));
  write("done", String(SCENES.length));
}

const live = new Poco(screen, { displayListLength: DISPLAY_LIST_BYTES, pixels: SCREEN_SIZE * STRIP_LINES });
const liveView = new DialView(live);
let shown = 0;
Timer.repeat(() => {
  liveView.draw(live, frames[shown % frames.length]);
  shown += 1;
}, LIVE_INTERVAL_MS);
