import type { PocoPrototype } from "commodetto/Poco";
import { DIAL_SILENCE_MS, type DialButton, type DialButtonKind } from "dial";
import {
  BREATH_FRAME_MS,
  BREATH_REDRAW_STEP,
  breathLevel,
  durationOf,
  easeOut,
  progressAt,
  type Step,
  slideStep,
  TRANSITION_FRAME_MS,
} from "motion";
import {
  type Command,
  EMPTY_LABELS,
  encode,
  FIRMWARE_VERSION,
  hello,
  type Labels,
  type ListenState,
  type Outbound,
  parseCommand,
  type Style,
} from "protocol";
import { enterSun, SUN_BOUNDS, SUN_FRAME_MS, SUN_RESTING, type SunTimeline, sunKey, sunLookAt, sunPhaseOf, sunVisible } from "sun";
import {
  BREATH_BOUNDS,
  type Cover,
  type DialView,
  type Frame,
  FULL,
  type Motion,
  type Rect,
  SCREEN_SIZE,
  STILL,
  unionRect,
} from "view";

export const VOLUME_SHOW_MS = 1500;
export const LISTEN_GRACE_MS = 2000;
export const LISTEN_STALE_MS = 15000;
export const VOICE_STALE_MS = 120000;
const FULL_AREA = SCREEN_SIZE * SCREEN_SIZE;

export interface Host {
  send(text: string): void;
  now(): number;
  micros(): number;
  memory(): [number, number, number];
  screen(on: boolean): void;
}

interface ListenClock {
  readonly state: ListenState;
  readonly since: number;
  readonly ms: number;
}

interface Transition {
  readonly from: Frame;
  readonly start: number;
  readonly step: Step;
  readonly area: Rect;
}

const OFF: ListenClock = { state: "off", since: 0, ms: 0 };
const UNHEARD = { state: "off", sun: null } as const;

const sameLabels = (a: Labels, b: Labels) =>
  a.green === b.green &&
  a.magenta === b.magenta &&
  a.title === b.title &&
  a.at === b.at &&
  a.of === b.of &&
  a.greenIcon === b.greenIcon &&
  a.magentaIcon === b.magentaIcon &&
  a.tint === b.tint;

export class DialApp {
  private labels: Labels = EMPTY_LABELS;
  private booting = true;
  private screenOn = true;
  private heardAt = 0;
  private listen: ListenClock = OFF;
  private sun: SunTimeline = SUN_RESTING;
  private raised = false;
  private drawnSun = "";
  private lastSunFrame = Number.NEGATIVE_INFINITY;
  private volume: { level: number; max: number; until: number } | null = null;
  private transition: Transition | null = null;
  private pending: Rect | null = null;
  private lastTransitionFrame = Number.NEGATIVE_INFINITY;
  private breathSince = 0;
  private drawnBreath = 1;
  private lastBreathFrame = Number.NEGATIVE_INFINITY;
  private frames = 0;
  private fullMs = 0;
  private partialMs = 0;
  private maxMs = 0;

  constructor(
    private readonly view: DialView,
    private readonly poco: PocoPrototype,
    private readonly host: Host,
    private style: Style,
  ) {}

  private send(message: Outbound) {
    this.host.send(encode(message));
  }

  start() {
    this.render(this.host.now(), FULL, STILL);
    this.send(hello());
  }

  wheel = (direction: 1 | -1) => {
    this.send({ t: "wheel", d: direction });
    this.settle(this.host.now());
  };

  button = (name: DialButton, kind: DialButtonKind) => {
    this.send({ t: "button", b: name, k: kind });
    this.settle(this.host.now());
  };

  maintenance = () => {
    this.send({ t: "maintenance" });
    this.settle(this.host.now());
  };

  receive(line: string, now: number) {
    this.heardAt = now;
    const command = parseCommand(line);
    if (command) this.apply(command, now);
  }

  get animating() {
    return this.transition !== null;
  }

  private invalidate(area: Rect) {
    this.pending = unionRect(this.pending, area);
  }

  private settle(now: number) {
    if (this.transition) {
      this.invalidate(this.transition.area);
      this.transition = null;
    }
    if (this.view.breathes(this.frame(now))) this.invalidate(BREATH_BOUNDS);
    this.breathSince = now;
  }

  private change(now: number, mutate: () => void, cut = false) {
    const interrupted = this.transition?.area ?? null;
    this.settle(now);
    const before = this.frame(now);
    mutate();
    const after = this.frame(now);
    if (before.cover || after.cover) {
      if (before.cover !== after.cover) this.invalidate(FULL);
      return;
    }
    if (cut) {
      this.invalidate(FULL);
      return;
    }
    const step = before.volume || after.volume ? 0 : slideStep(before.labels, after.labels);
    let area = this.view.transitionBounds(before, after, step);
    if (this.view.breathes(before) !== this.view.breathes(after)) area = unionRect(area, BREATH_BOUNDS);
    if (!area) return;
    this.transition = { from: before, start: now, step, area: unionRect(area, interrupted) ?? area };
    this.lastTransitionFrame = Number.NEGATIVE_INFINITY;
  }

  private setSun(now: number) {
    this.listen = OFF;
    this.sun = enterSun(this.sun, "rest", now);
  }

  private listenTo(state: ListenState, ms: number, now: number) {
    if (state === "off") {
      if (this.listen.state !== "off") this.setSun(now);
      return;
    }
    this.sun = enterSun(this.sun, sunPhaseOf(state), now);
    const raise = () => {
      this.listen = { state, since: now, ms };
      this.raised = true;
    };
    if (this.raised) raise();
    else this.change(now, raise);
  }

  private apply(command: Command, now: number) {
    switch (command.t) {
      case "ping":
        this.send({ t: "pong" });
        return;
      case "hello":
        this.send(hello());
        return;
      case "labels":
        if (!this.booting && sameLabels(command.labels, this.labels)) return;
        this.change(now, () => {
          this.labels = command.labels;
          this.booting = false;
        });
        return;
      case "screen":
        if (command.on === this.screenOn) return;
        this.change(now, () => {
          this.screenOn = command.on;
        });
        this.host.screen(command.on);
        return;
      case "listen":
        this.listenTo(command.state, command.ms, now);
        return;
      case "volume":
        this.change(
          now,
          () => {
            this.volume = { level: command.level, max: command.max, until: now + VOLUME_SHOW_MS };
          },
          true,
        );
        return;
      case "style":
        this.change(
          now,
          () => {
            this.style = command.style;
          },
          true,
        );
        return;
      case "stats": {
        const [free, minFree, largest] = this.host.memory();
        this.send({
          t: "stats",
          fw: FIRMWARE_VERSION,
          style: this.style,
          uptimeMs: Math.round(now),
          free,
          minFree,
          largest,
          frames: this.frames,
          fullMs: this.fullMs,
          partialMs: this.partialMs,
          maxMs: this.maxMs,
        });
        this.maxMs = 0;
        return;
      }
    }
  }

  private cover(): Cover | null {
    if (!this.screenOn) return "dark";
    return this.booting ? "logo" : null;
  }

  frame(now: number): Frame {
    const cover = this.cover();
    if (cover) return { style: this.style, labels: this.labels, listening: UNHEARD, volume: null, cover };
    return {
      style: this.style,
      labels: this.labels,
      listening: { state: this.listen.state, sun: this.raised ? sunLookAt(this.sun, now) : null },
      volume: this.volume ? { level: this.volume.level, max: this.volume.max } : null,
    };
  }

  private fallSilent(now: number) {
    if (this.booting || now - this.heardAt < DIAL_SILENCE_MS) return;
    if (this.labels === EMPTY_LABELS && this.listen === OFF && !this.volume) return;
    this.change(now, () => {
      this.labels = EMPTY_LABELS;
      this.setSun(now);
      this.raised = false;
      this.volume = null;
    });
  }

  private expire(now: number) {
    this.fallSilent(now);
    if (this.volume && now >= this.volume.until) {
      this.change(now, () => {
        this.volume = null;
      });
    }
    const { state, since, ms } = this.listen;
    if (state === "off") {
      if (this.raised && !sunVisible(sunLookAt(this.sun, now))) {
        this.change(now, () => {
          this.raised = false;
        });
      }
      return;
    }
    if (now - since >= this.staleAfter(state, ms)) this.setSun(now);
  }

  private staleAfter(state: ListenState, ms: number) {
    if (state === "wait" && ms > 0) return ms + LISTEN_GRACE_MS;
    return state === "think" || state === "speak" ? VOICE_STALE_MS : LISTEN_STALE_MS;
  }

  private render(now: number, area: Rect, motion: Motion) {
    const before = this.host.micros();
    this.view.draw(this.poco, this.frame(now), area, motion);
    const elapsed = Math.round((this.host.micros() - before) / 100) / 10;
    if (area.width * area.height >= FULL_AREA) this.fullMs = elapsed;
    else this.partialMs = elapsed;
    this.maxMs = Math.max(this.maxMs, elapsed);
    this.frames += 1;
  }

  tick(now: number) {
    this.expire(now);
    let area = this.pending;
    this.pending = null;
    let motion: Motion = STILL;
    const transition = this.transition;
    if (transition) {
      const linear = progressAt(now - transition.start, durationOf(transition.step));
      if (linear >= 1) {
        area = unionRect(area, transition.area);
        this.transition = null;
      } else {
        if (now - this.lastTransitionFrame >= TRANSITION_FRAME_MS) {
          area = unionRect(area, transition.area);
          this.lastTransitionFrame = now;
        }
        motion = { from: transition.from, progress: easeOut(linear), step: transition.step, breath: 1 };
      }
    }
    const frame = this.frame(now);
    if (this.view.breathes(frame)) {
      const level = breathLevel(now - this.breathSince);
      const due = now - this.lastBreathFrame >= BREATH_FRAME_MS && Math.abs(level - this.drawnBreath) >= BREATH_REDRAW_STEP;
      if (area || due) {
        area = unionRect(area, BREATH_BOUNDS);
        this.drawnBreath = level;
        this.lastBreathFrame = now;
      }
      motion = { ...motion, breath: level };
    }
    const look = frame.listening.sun;
    if (look && !frame.volume) {
      const key = sunKey(look);
      if (key !== this.drawnSun && (area || now - this.lastSunFrame >= SUN_FRAME_MS)) {
        area = unionRect(area, SUN_BOUNDS);
        this.drawnSun = key;
        this.lastSunFrame = now;
      }
    } else this.drawnSun = "";
    if (area) this.render(now, area, motion);
  }
}
