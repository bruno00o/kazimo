import { describe, expect, test } from "bun:test";
import type { KioskToDaemon } from "@kazimo/shared";
import { createVoiceSession } from "./voice";

const AUDIO = new ArrayBuffer(4);

function harness() {
  const sent: KioskToDaemon["type"][] = [];
  const messages: KioskToDaemon[] = [];
  const finishers: Array<() => void> = [];
  const stopped: number[] = [];
  const session = createVoiceSession(
    (message) => {
      sent.push(message.type);
      messages.push(message);
    },
    (_audio, onFinished) => {
      const index = finishers.length;
      finishers.push(onFinished);
      return { stop: () => stopped.push(index) };
    },
  );
  return { session, sent, messages, finishers, stopped };
}

describe("voice session", () => {
  test("a voice announces its start and its end", () => {
    const { session, sent, finishers } = harness();
    session.play(AUDIO);
    finishers[0]?.();
    expect(sent).toEqual(["playback-start", "playback-end"]);
  });

  test("a call never sends a playback end", () => {
    const { session, sent, messages } = harness();
    session.setCallActive(true);
    session.setCallActive(true);
    session.setCallActive(false);
    expect(sent).toEqual(["call-state", "call-state"]);
    expect(messages).toEqual([
      { type: "call-state", active: true },
      { type: "call-state", active: false },
    ]);
  });

  test("a voice ending during a call still reports only its own end", () => {
    const { session, sent, finishers } = harness();
    session.setCallActive(true);
    session.play(AUDIO);
    finishers[0]?.();
    session.setCallActive(false);
    expect(sent).toEqual(["call-state", "playback-start", "playback-end", "call-state"]);
  });

  test("a voice replaced by another sends no end in between", () => {
    const { session, sent, finishers, stopped } = harness();
    session.play(AUDIO);
    session.play(AUDIO);
    finishers[0]?.();
    expect(stopped).toEqual([0]);
    expect(sent).toEqual(["playback-start"]);
    finishers[1]?.();
    expect(sent).toEqual(["playback-start", "playback-end"]);
  });

  test("a double finish reports one end", () => {
    const { session, sent, finishers } = harness();
    session.play(AUDIO);
    finishers[0]?.();
    finishers[0]?.();
    expect(sent).toEqual(["playback-start", "playback-end"]);
  });

  test("a reconnection restores the state on a fresh daemon listener", () => {
    const { session, sent } = harness();
    session.setCallActive(true);
    session.play(AUDIO);
    sent.length = 0;
    session.resync();
    expect(sent).toEqual(["call-state", "playback-start"]);
  });
});
