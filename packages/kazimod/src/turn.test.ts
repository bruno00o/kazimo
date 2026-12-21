import { describe, expect, test } from "bun:test";
import { createListener } from "./listen";
import { createVoiceTurn } from "./turn";
import type { WakeModels } from "./wake";

function harness(options: { alive?: boolean } = {}) {
  const calls: string[] = [];
  const state = { alive: options.alive ?? true, awaiting: false };
  const turn = createVoiceTurn({
    listener: () => ({
      setSuppressed: (value) => calls.push(`suppressed:${value}`),
      openFollowup: () => calls.push("followup"),
      rearm: () => calls.push("rearm"),
      cancelCapture: () => calls.push("cancel"),
    }),
    conversationAlive: () => state.alive,
    awaitingAnswer: () => state.awaiting,
    endConversation: () => {
      state.alive = false;
      calls.push("end");
    },
    log: () => {},
  });
  return { turn, calls, state };
}

const count = (calls: string[], name: string) => calls.filter((call) => call === name).length;

describe("follow-up after a voice", () => {
  test("the end of a voice opens a follow-up while the conversation lives", () => {
    const { turn, calls } = harness();
    turn.voiceStarted();
    turn.voiceEnded();
    expect(count(calls, "followup")).toBe(1);
  });

  test("a settled exchange opens nothing", () => {
    const { turn, calls } = harness();
    turn.voiceStarted();
    turn.settleNextVoice(true);
    turn.voiceEnded();
    expect(count(calls, "followup")).toBe(0);
  });

  test("the chain stops at three until the next wake", () => {
    const { turn, calls } = harness();
    for (let i = 0; i < 5; i++) {
      turn.voiceStarted();
      turn.voiceEnded();
    }
    expect(count(calls, "followup")).toBe(3);
    turn.woke();
    turn.voiceStarted();
    turn.voiceEnded();
    expect(count(calls, "followup")).toBe(4);
  });

  test("a read-back waiting for its yes keeps listening past the chain limit, then stops", () => {
    const { turn, calls, state } = harness();
    for (let i = 0; i < 3; i++) {
      turn.voiceStarted();
      turn.voiceEnded();
    }
    state.awaiting = true;
    for (let i = 0; i < 4; i++) {
      turn.voiceStarted();
      turn.voiceEnded();
    }
    expect(count(calls, "followup")).toBe(5);
  });

  test("past the chain limit, nothing waiting means the wake word again", () => {
    const { turn, calls, state } = harness();
    for (let i = 0; i < 3; i++) {
      turn.voiceStarted();
      turn.voiceEnded();
    }
    state.awaiting = true;
    turn.voiceStarted();
    turn.voiceEnded();
    state.awaiting = false;
    turn.voiceStarted();
    turn.voiceEnded();
    expect(count(calls, "followup")).toBe(4);
  });

  test("a stray end without a voice opens nothing", () => {
    const { turn, calls } = harness();
    turn.voiceEnded();
    expect(count(calls, "followup")).toBe(0);
  });
});

describe("a new wake replaces what was pending", () => {
  test("a reply from before the wake is no longer current", () => {
    const { turn } = harness();
    const pending = turn.exchange();
    turn.woke();
    expect(turn.exchange()).not.toBe(pending);
    expect(turn.admitTranscript("quel temps fait-il", pending)).toBe(false);
  });
});

describe("calls close the conversation", () => {
  test("hanging up opens no follow-up and ends the conversation", () => {
    const { turn, calls, state } = harness();
    turn.callChanged(true);
    state.alive = true;
    turn.callChanged(false);
    expect(count(calls, "followup")).toBe(0);
    expect(count(calls, "end")).toBe(2);
    expect(state.alive).toBe(false);
  });

  test("an outgoing call placed by the agent: its spoken confirmation ends during the call", () => {
    const { turn, calls, state } = harness();
    turn.callChanged(true);
    turn.voiceStarted();
    state.alive = true;
    turn.voiceEnded();
    expect(count(calls, "followup")).toBe(0);
    turn.callChanged(false);
    expect(count(calls, "followup")).toBe(0);
    expect(state.alive).toBe(false);
  });

  test("a voice outlasting the call opens nothing either", () => {
    const { turn, calls } = harness();
    turn.voiceStarted();
    turn.callChanged(true);
    turn.callChanged(false);
    turn.voiceEnded();
    expect(count(calls, "followup")).toBe(0);
  });

  test("the microphone stays suppressed while a voice outlives the call", () => {
    const { turn, calls } = harness();
    turn.voiceStarted();
    turn.callChanged(true);
    turn.callChanged(false);
    expect(calls.filter((call) => call.startsWith("suppressed")).at(-1)).toBe("suppressed:true");
  });

  test("a voice ending during a call does not release the microphone", () => {
    const { turn, calls } = harness();
    turn.callChanged(true);
    turn.voiceStarted();
    turn.voiceEnded();
    expect(calls.filter((call) => call.startsWith("suppressed")).at(-1)).toBe("suppressed:true");
  });

  test("ringing ends the conversation, cancels the capture and invalidates pending replies once", () => {
    const { turn, calls } = harness();
    const before = turn.exchange();
    turn.ringingChanged(true);
    turn.ringingChanged(true);
    expect(count(calls, "cancel")).toBe(1);
    expect(count(calls, "end")).toBe(2);
    expect(turn.exchange()).toBe(before + 1);
  });

  test("a transcript landing during a call never reaches the agent", () => {
    const { turn } = harness();
    const exchange = turn.exchange();
    turn.callChanged(true);
    expect(turn.admitTranscript("que tempo faz", exchange)).toBe(false);
  });
});

describe("the dial stops a voice", () => {
  test("stopping releases the microphone without any follow-up", () => {
    const { turn, calls } = harness();
    turn.voiceStarted();
    turn.voiceStopped();
    expect(calls.at(-1)).toBe("suppressed:false");
    expect(count(calls, "followup")).toBe(0);
  });

  test("a late end after the stop opens nothing", () => {
    const { turn, calls } = harness();
    turn.voiceStarted();
    turn.voiceStopped();
    turn.voiceEnded();
    expect(count(calls, "followup")).toBe(0);
  });

  test("a reply pending at the stop is invalidated, the next one is not", () => {
    const { turn } = harness();
    const pending = turn.exchange();
    turn.voiceStarted();
    turn.voiceStopped();
    expect(turn.exchange()).not.toBe(pending);
    expect(turn.admitTranscript("que tempo faz", pending)).toBe(false);
    expect(turn.admitTranscript("que tempo faz", turn.exchange())).toBe(true);
  });

  test("the conversation survives a stop for the next wake", () => {
    const { turn, calls, state } = harness();
    turn.voiceStarted();
    turn.voiceStopped();
    expect(state.alive).toBe(true);
    expect(count(calls, "end")).toBe(0);
  });
});

describe("a bare wake word", () => {
  test("rearms once per wake and never reaches the agent", () => {
    const { turn, calls } = harness();
    expect(turn.admitTranscript("Quasimo.", turn.exchange())).toBe(false);
    expect(turn.admitTranscript("Kazimo", turn.exchange())).toBe(false);
    expect(turn.admitTranscript("CASIMO!", turn.exchange())).toBe(false);
    expect(count(calls, "rearm")).toBe(1);
    turn.woke();
    expect(turn.admitTranscript("Kasimo", turn.exchange())).toBe(false);
    expect(count(calls, "rearm")).toBe(2);
  });

  test("a real question goes through", () => {
    const { turn, calls } = harness();
    expect(turn.admitTranscript("Kazimo, que tempo faz?", turn.exchange())).toBe(true);
    expect(count(calls, "rearm")).toBe(0);
  });

  test("filler and captions heard on silence are treated the same way", () => {
    const { turn, calls } = harness();
    expect(turn.admitTranscript("Hmm.", turn.exchange())).toBe(false);
    expect(turn.admitTranscript("Thanks for watching!", turn.exchange())).toBe(false);
    expect(count(calls, "rearm")).toBe(1);
    turn.woke();
    expect(turn.admitTranscript("Legendas pela comunidade Amara.org", turn.exchange())).toBe(false);
    expect(count(calls, "rearm")).toBe(2);
  });

  test("an empty transcript is dropped without rearming", () => {
    const { turn, calls } = harness();
    expect(turn.admitTranscript("  ", turn.exchange())).toBe(false);
    expect(count(calls, "rearm")).toBe(0);
  });
});

describe("with a real listener", () => {
  const FRAME_BYTES = 1280 * 2;
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const silentModels = (speech: Set<number>): WakeModels => {
    let frame = 0;
    return {
      createDetector: () => ({ feed: async () => 0 }),
      createVad: () => ({
        feed: async () => Array(2).fill(speech.has(frame++) ? 0.9 : 0.1),
        reset: () => {},
      }),
    };
  };

  test("an announcement during a follow-up is never transcribed, and the follow-up comes back after it", async () => {
    const utterances: Uint8Array[][] = [];
    const listener = createListener(silentModels(new Set([0, 1, 2, 3, 4, 5, 6, 7])), 0.5, {
      onWake: () => {},
      onUtterance: (frames) => utterances.push(frames),
    });
    const turn = createVoiceTurn({
      listener: () => listener,
      conversationAlive: () => true,
      awaitingAnswer: () => false,
      endConversation: () => {},
      log: () => {},
    });
    const push = async (frames: number) => {
      for (let i = 0; i < frames; i++) {
        listener.push(new Uint8Array(FRAME_BYTES).fill(40));
        await flush();
      }
    };
    turn.voiceStarted();
    turn.voiceEnded();
    await flush();
    await push(3);
    turn.voiceStarted();
    await push(30);
    expect(utterances.length).toBe(0);
    turn.voiceEnded();
    await flush();
    await push(20);
    expect(utterances.length).toBe(1);
  });

  test("a call starting during a follow-up closes it without emitting", async () => {
    const utterances: Uint8Array[][] = [];
    const listener = createListener(silentModels(new Set([0, 1, 2, 3, 4, 5])), 0.5, {
      onWake: () => {},
      onUtterance: (frames) => utterances.push(frames),
    });
    const turn = createVoiceTurn({
      listener: () => listener,
      conversationAlive: () => true,
      awaitingAnswer: () => false,
      endConversation: () => {},
      log: () => {},
    });
    listener.openFollowup();
    listener.push(new Uint8Array(FRAME_BYTES).fill(40));
    await flush();
    turn.callChanged(true);
    for (let i = 0; i < 30; i++) {
      listener.push(new Uint8Array(FRAME_BYTES).fill(40));
      await flush();
    }
    expect(utterances.length).toBe(0);
  });
});
