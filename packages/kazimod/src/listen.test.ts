import { describe, expect, test } from "bun:test";
import { createListener, type UtteranceMeta } from "./listen";
import type { WakeModels } from "./wake";

const FRAME_BYTES = 1280 * 2;
const VAD_PROBS_PER_FRAME = 2;

interface Script {
  scores: number[];
  speechFrames: Set<number>;
}

function stubModels(script: Script): WakeModels {
  let scoreIndex = 0;
  let vadIndex = 0;
  return {
    createDetector: () => ({
      feed: async () => script.scores[scoreIndex++] ?? 0,
    }),
    createVad: () => ({
      feed: async () => {
        const frame = vadIndex++;
        const prob = script.speechFrames.has(frame) ? 0.9 : 0.1;
        return Array(VAD_PROBS_PER_FRAME).fill(prob);
      },
      reset: () => {},
    }),
  };
}

function frame(fill: number): Uint8Array {
  return new Uint8Array(FRAME_BYTES).fill(fill);
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function run(script: Script, frameCount: number) {
  const wakes: number[] = [];
  const utterances: Uint8Array[][] = [];
  const listener = createListener(stubModels(script), 0.5, {
    onWake: () => wakes.push(1),
    onUtterance: (frames) => utterances.push(frames),
  });
  for (let i = 0; i < frameCount; i++) {
    listener.push(frame(i % 256));
    await flush();
  }
  return { wakes, utterances, listener };
}

describe("createListener", () => {
  test("fires wake after two consecutive frames above threshold and includes preroll", async () => {
    const scores = [0, 0, 0, 0, 0, 0.9, 0.9];
    const speech = new Set([0, 1, 2]);
    const { wakes, utterances } = await run({ scores, speechFrames: speech }, 40);
    expect(wakes.length).toBe(1);
    expect(utterances.length).toBe(1);
    expect(utterances[0]?.length).toBeGreaterThanOrEqual(4);
  });

  test("near-silent frames never wake regardless of score", async () => {
    const wakes: number[] = [];
    const listener = createListener(
      stubModels({ scores: Array(20).fill(0.9), speechFrames: new Set() }),
      0.5,
      { onWake: () => wakes.push(1), onUtterance: () => {} },
    );
    for (let i = 0; i < 10; i++) {
      listener.push(new Uint8Array(FRAME_BYTES));
      await flush();
    }
    expect(wakes.length).toBe(0);
  });

  test("an energy dip between debounce frames does not block the wake", async () => {
    const wakes: number[] = [];
    const listener = createListener(
      stubModels({ scores: [0, 0, 0.9, 0.9], speechFrames: new Set([0, 1, 2]) }),
      0.5,
      { onWake: () => wakes.push(1), onUtterance: () => {} },
    );
    listener.push(frame(10));
    listener.push(frame(10));
    listener.push(new Uint8Array(FRAME_BYTES));
    listener.push(new Uint8Array(FRAME_BYTES));
    await flush();
    expect(wakes.length).toBe(1);
  });

  test("reports scores above the floor while watching", async () => {
    const reports: Array<[number, number]> = [];
    const listener = createListener(stubModels({ scores: [0.1, 0.3, 0.1], speechFrames: new Set() }), 0.5, {
      onWake: () => {},
      onUtterance: () => {},
      onScore: (score, rms) => reports.push([score, rms]),
    });
    for (let i = 0; i < 3; i++) {
      listener.push(frame(10));
      await flush();
    }
    expect(reports.length).toBe(1);
    expect(reports[0]?.[0]).toBe(0.3);
    expect(reports[0]?.[1]).toBeGreaterThan(0);
  });

  test("a single frame above threshold does not wake", async () => {
    const scores = [0, 0.9, 0, 0, 0.9, 0];
    const { wakes } = await run({ scores, speechFrames: new Set() }, 20);
    expect(wakes.length).toBe(0);
  });

  test("aborts a window with no speech", async () => {
    const scores = [0, 0, 0.9, 0.9];
    const { wakes, utterances } = await run({ scores, speechFrames: new Set() }, 80);
    expect(wakes.length).toBe(1);
    expect(utterances.length).toBe(0);
  });

  test("push to talk collects frames and emits on end", async () => {
    const listener = createListener(stubModels({ scores: [], speechFrames: new Set() }), 0.5, {
      onWake: () => {},
      onUtterance: (frames) => {
        expect(frames.length).toBe(3);
      },
    });
    listener.forceStart();
    listener.push(frame(1));
    listener.push(frame(2));
    listener.push(frame(3));
    await flush();
    listener.forceEnd();
    await flush();
  });

  test("suppression blocks wake detection", async () => {
    const wakes: number[] = [];
    const listener = createListener(
      stubModels({ scores: Array(30).fill(0.9), speechFrames: new Set() }),
      0.5,
      { onWake: () => wakes.push(1), onUtterance: () => {} },
    );
    listener.setSuppressed(true);
    for (let i = 0; i < 10; i++) {
      listener.push(frame(i));
      await flush();
    }
    expect(wakes.length).toBe(0);
  });

  test("follow-up window captures speech without a wake word", async () => {
    const wakes: number[] = [];
    const utterances: Uint8Array[][] = [];
    const listener = createListener(
      stubModels({ scores: Array(40).fill(0), speechFrames: new Set([0, 1, 2]) }),
      0.5,
      { onWake: () => wakes.push(1), onUtterance: (frames) => utterances.push(frames) },
    );
    listener.openFollowup();
    for (let i = 0; i < 30; i++) {
      listener.push(frame(i));
      await flush();
    }
    expect(wakes.length).toBe(0);
    expect(utterances.length).toBe(1);
  });

  test("follow-up window closes silently when nobody speaks", async () => {
    const wakes: number[] = [];
    const utterances: Uint8Array[][] = [];
    const listener = createListener(
      stubModels({ scores: Array(40).fill(0), speechFrames: new Set() }),
      0.5,
      { onWake: () => wakes.push(1), onUtterance: (frames) => utterances.push(frames) },
      1600,
    );
    listener.openFollowup();
    for (let i = 0; i < 30; i++) {
      listener.push(frame(i));
      await flush();
    }
    expect(wakes.length).toBe(0);
    expect(utterances.length).toBe(0);
  });

  test("follow-up window trims waiting silence so late speech keeps a full window", async () => {
    const utterances: Uint8Array[][] = [];
    const listener = createListener(
      stubModels({ scores: Array(80).fill(0), speechFrames: new Set([40, 41, 42]) }),
      0.5,
      { onWake: () => {}, onUtterance: (frames) => utterances.push(frames) },
      8000,
    );
    listener.openFollowup();
    for (let i = 0; i < 70; i++) {
      listener.push(frame(i));
      await flush();
    }
    expect(utterances.length).toBe(1);
    expect(utterances[0]?.length).toBeLessThan(30);
  });

  test("utterance meta carries the follow-up flag and a finite speech level", async () => {
    const metas: UtteranceMeta[] = [];
    const listener = createListener(
      stubModels({ scores: Array(40).fill(0), speechFrames: new Set([0, 1, 2]) }),
      0.5,
      { onWake: () => {}, onUtterance: (_frames, meta) => metas.push(meta) },
    );
    listener.openFollowup();
    for (let i = 0; i < 30; i++) {
      listener.push(frame(50));
      await flush();
    }
    expect(metas.length).toBe(1);
    expect(metas[0]?.followup).toBe(true);
    expect(metas[0]?.level).toBeGreaterThan(0);
  });

  test("follow-up window does not open during push to talk", async () => {
    const utterances: Uint8Array[][] = [];
    const listener = createListener(stubModels({ scores: [], speechFrames: new Set() }), 0.5, {
      onWake: () => {},
      onUtterance: (frames) => utterances.push(frames),
    });
    listener.forceStart();
    listener.openFollowup();
    listener.push(frame(1));
    listener.push(frame(2));
    await flush();
    listener.forceEnd();
    await flush();
    expect(utterances.length).toBe(1);
    expect(utterances[0]?.length).toBe(2);
  });

  test("a voice starting during a follow-up closes it without emitting", async () => {
    const utterances: Uint8Array[][] = [];
    const listener = createListener(
      stubModels({ scores: Array(60).fill(0), speechFrames: new Set([0, 1, 2, 3, 4, 5]) }),
      0.5,
      { onWake: () => {}, onUtterance: (frames) => utterances.push(frames) },
    );
    listener.openFollowup();
    for (let i = 0; i < 3; i++) {
      listener.push(frame(50));
      await flush();
    }
    listener.setSuppressed(true);
    for (let i = 0; i < 40; i++) {
      listener.push(frame(50));
      await flush();
    }
    expect(utterances.length).toBe(0);
  });

  test("a voice starting during a capture after the wake word closes it without emitting", async () => {
    const utterances: Uint8Array[][] = [];
    const listener = createListener(
      stubModels({ scores: [0, 0.9, 0.9, ...Array(60).fill(0)], speechFrames: new Set([0, 1, 2]) }),
      0.5,
      { onWake: () => {}, onUtterance: (frames) => utterances.push(frames) },
    );
    for (let i = 0; i < 5; i++) {
      listener.push(frame(50));
      await flush();
    }
    listener.setSuppressed(true);
    for (let i = 0; i < 30; i++) {
      listener.push(frame(50));
      await flush();
    }
    expect(utterances.length).toBe(0);
  });

  test("suppression leaves push to talk alone", async () => {
    const utterances: Uint8Array[][] = [];
    const listener = createListener(stubModels({ scores: [], speechFrames: new Set() }), 0.5, {
      onWake: () => {},
      onUtterance: (frames) => utterances.push(frames),
    });
    listener.forceStart();
    listener.push(frame(1));
    await flush();
    listener.setSuppressed(true);
    listener.forceEnd();
    await flush();
    expect(utterances.length).toBe(1);
  });

  test("a follow-up never opens while suppressed", async () => {
    const utterances: Uint8Array[][] = [];
    const listener = createListener(
      stubModels({ scores: Array(30).fill(0), speechFrames: new Set([0, 1, 2]) }),
      0.5,
      { onWake: () => {}, onUtterance: (frames) => utterances.push(frames) },
    );
    listener.setSuppressed(true);
    listener.openFollowup();
    for (let i = 0; i < 25; i++) {
      listener.push(frame(50));
      await flush();
    }
    expect(utterances.length).toBe(0);
  });

  test("rearm opens a post-wake window without firing onWake", async () => {
    const wakes: number[] = [];
    const rearms: number[] = [];
    const metas: UtteranceMeta[] = [];
    const listener = createListener(
      stubModels({ scores: Array(40).fill(0), speechFrames: new Set([0, 1, 2]) }),
      0.5,
      {
        onWake: () => wakes.push(1),
        onRearm: () => rearms.push(1),
        onUtterance: (_frames, meta) => metas.push(meta),
      },
    );
    listener.rearm();
    for (let i = 0; i < 30; i++) {
      listener.push(frame(50));
      await flush();
    }
    expect(wakes.length).toBe(0);
    expect(rearms.length).toBe(1);
    expect(metas.length).toBe(1);
    expect(metas[0]?.followup).toBe(false);
  });

  test("a rearmed window closes silently after the post-wake delay", async () => {
    const utterances: Uint8Array[][] = [];
    const listener = createListener(stubModels({ scores: Array(80).fill(0), speechFrames: new Set() }), 0.5, {
      onWake: () => {},
      onUtterance: (frames) => utterances.push(frames),
    });
    listener.rearm();
    for (let i = 0; i < 60; i++) {
      listener.push(frame(50));
      await flush();
    }
    expect(utterances.length).toBe(0);
  });

  test("rearm does nothing while suppressed", async () => {
    const rearms: number[] = [];
    const listener = createListener(stubModels({ scores: [], speechFrames: new Set() }), 0.5, {
      onWake: () => {},
      onRearm: () => rearms.push(1),
      onUtterance: () => {},
    });
    listener.setSuppressed(true);
    listener.rearm();
    await flush();
    expect(rearms.length).toBe(0);
  });

  test("ignores frames with unexpected size", async () => {
    const wakes: number[] = [];
    const listener = createListener(
      stubModels({ scores: Array(10).fill(0.9), speechFrames: new Set() }),
      0.5,
      { onWake: () => wakes.push(1), onUtterance: () => {} },
    );
    for (let i = 0; i < 10; i++) {
      listener.push(new Uint8Array(100));
      await flush();
    }
    expect(wakes.length).toBe(0);
  });
});

describe("capture window events", () => {
  const POST_WAKE_WAIT_MS = 4000;
  const PREROLL_MS = 4 * 80;

  function watchWindow(script: Script, followupAbortMs?: number) {
    const events: string[] = [];
    const listener = createListener(
      stubModels(script),
      0.5,
      {
        onWake: () => {},
        onUtterance: () => events.push("utterance"),
        onWindowOpen: (waitMs) => events.push(`wait ${waitMs}`),
        onSpeech: () => events.push("hear"),
        onWindowClose: () => events.push("off"),
      },
      followupAbortMs,
    );
    const feed = async (count: number) => {
      for (let i = 0; i < count; i++) {
        listener.push(frame(50));
        await flush();
      }
    };
    return { events, listener, feed };
  }

  test("a wake word opens a window for what is left of the post-wake wait, then speech and the close follow", async () => {
    const { events, feed } = watchWindow({
      scores: [0, 0, 0, 0, 0, 0.9, 0.9],
      speechFrames: new Set([0, 1, 2]),
    });
    await feed(40);
    expect(events).toEqual([`wait ${POST_WAKE_WAIT_MS - PREROLL_MS}`, "hear", "off", "utterance"]);
  });

  test("speech over many frames is heard once", async () => {
    const { events, feed } = watchWindow({
      scores: [0, 0.9, 0.9],
      speechFrames: new Set([0, 1, 2, 3, 4, 5, 6]),
    });
    await feed(40);
    expect(events.filter((event) => event === "hear")).toEqual(["hear"]);
  });

  test("a window nobody speaks into closes without being heard", async () => {
    const { events, feed } = watchWindow({ scores: [0, 0.9, 0.9], speechFrames: new Set() });
    await feed(80);
    expect(events).toEqual([`wait ${POST_WAKE_WAIT_MS - 3 * 80}`, "off"]);
  });

  test("a follow-up waits for its configured length", async () => {
    const { events, listener, feed } = watchWindow(
      { scores: Array(40).fill(0), speechFrames: new Set() },
      1600,
    );
    listener.openFollowup();
    await feed(30);
    expect(events).toEqual(["wait 1600", "off"]);
  });

  test("a rearmed window waits the whole post-wake delay", async () => {
    const { events, listener } = watchWindow({ scores: [], speechFrames: new Set() });
    listener.rearm();
    await flush();
    expect(events).toEqual([`wait ${POST_WAKE_WAIT_MS}`]);
  });

  test("a cancelled window closes", async () => {
    const { events, listener, feed } = watchWindow({ scores: Array(10).fill(0), speechFrames: new Set() });
    listener.openFollowup();
    await feed(2);
    listener.cancelCapture();
    await flush();
    expect(events).toEqual(["wait 8000", "off"]);
  });

  test("a voice starting while speech is heard closes the window", async () => {
    const { events, listener, feed } = watchWindow({
      scores: Array(10).fill(0),
      speechFrames: new Set([0, 1]),
    });
    listener.openFollowup();
    await feed(2);
    listener.setSuppressed(true);
    await flush();
    expect(events).toEqual(["wait 8000", "hear", "off"]);
  });

  test("push to talk closes an open window and opens none of its own", async () => {
    const { events, listener, feed } = watchWindow({ scores: Array(10).fill(0), speechFrames: new Set() });
    listener.openFollowup();
    await feed(1);
    listener.forceStart();
    await feed(2);
    listener.forceEnd();
    await flush();
    expect(events).toEqual(["wait 8000", "off", "utterance"]);
  });
});
