import { describe, expect, test } from "bun:test";
import { createVoiceState, VOICE_REST_GRACE_MS, type VoiceSignal } from "./voice-state";

function harness() {
  const signals: VoiceSignal[] = [];
  const timers: { run: () => void; due: number; live: boolean }[] = [];
  let clock = 0;
  const voice = createVoiceState(
    (signal) => signals.push(signal),
    (run, delayMs) => {
      const timer = { run, due: clock + delayMs, live: true };
      timers.push(timer);
      return () => {
        timer.live = false;
      };
    },
  );
  const advance = (ms: number) => {
    clock += ms;
    for (const timer of timers) {
      if (timer.live && timer.due <= clock) {
        timer.live = false;
        timer.run();
      }
    }
  };
  const states = () => signals.map((signal) => signal.s);
  return { voice, signals, states, advance };
}

describe("voice state for the sun", () => {
  test("a whole exchange rises, thinks, speaks, follows up and sets once", () => {
    const { voice, states, signals, advance } = harness();
    voice.windowOpened(4000, false);
    voice.speechHeard();
    voice.windowClosed();
    voice.thinking(true);
    voice.voice(true);
    voice.thinking(false);
    voice.voice(false);
    advance(50);
    voice.windowOpened(8000, true);
    voice.windowClosed();
    advance(VOICE_REST_GRACE_MS);
    expect(states()).toEqual(["wait", "hear", "think", "speak", "wait", "off"]);
    expect(signals[0]).toEqual({ s: "wait", ms: 4000, followup: false });
    expect(signals[4]).toEqual({ s: "wait", ms: 8000, followup: true });
  });

  test("the window closing does not set the sun when thinking follows right away", () => {
    const { voice, states, advance } = harness();
    voice.windowOpened(4000, false);
    voice.windowClosed();
    advance(10);
    voice.thinking(true);
    advance(VOICE_REST_GRACE_MS * 2);
    expect(states()).toEqual(["wait", "think"]);
  });

  test("a window that hears nothing sets the sun after the grace", () => {
    const { voice, states, advance } = harness();
    voice.windowOpened(4000, false);
    voice.windowClosed();
    advance(VOICE_REST_GRACE_MS - 1);
    expect(states()).toEqual(["wait"]);
    advance(1);
    expect(states()).toEqual(["wait", "off"]);
  });

  test("a voice stopped from the dial sets the sun when no follow-up opens", () => {
    const { voice, states, advance } = harness();
    voice.voice(true);
    voice.voice(false);
    advance(VOICE_REST_GRACE_MS);
    expect(states()).toEqual(["speak", "off"]);
  });

  test("the end of thinking is ignored once the voice speaks", () => {
    const { voice, states, advance } = harness();
    voice.thinking(true);
    voice.voice(true);
    voice.thinking(false);
    advance(VOICE_REST_GRACE_MS * 2);
    expect(states()).toEqual(["think", "speak"]);
  });

  test("a call sets the sun at once and a repeated state is not sent twice", () => {
    const { voice, states } = harness();
    voice.windowOpened(4000, false);
    voice.speechHeard();
    voice.speechHeard();
    voice.reset();
    voice.reset();
    expect(states()).toEqual(["wait", "hear", "off"]);
  });

  test("a repeated wait is sent again so the window length stays current", () => {
    const { voice, signals } = harness();
    voice.windowOpened(4000, false);
    voice.windowOpened(3000, false);
    expect(signals).toEqual([
      { s: "wait", ms: 4000, followup: false },
      { s: "wait", ms: 3000, followup: false },
    ]);
  });

  test("closing the kiosk socket sets a sun that was still up", () => {
    const { voice, states, advance } = harness();
    voice.voice(true);
    voice.voice(false);
    voice.dispose();
    advance(VOICE_REST_GRACE_MS);
    expect(states()).toEqual(["speak", "off"]);
    expect(voice.current()).toBe("off");
  });
});
