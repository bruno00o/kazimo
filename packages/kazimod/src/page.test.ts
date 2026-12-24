import { describe, expect, test } from "bun:test";
import type { DaemonToKiosk, DialLabelSet } from "@kazimo/shared";
import { BLANK_DIAL_LABELS } from "./dial";
import { createPageSeat } from "./page";

function frame() {
  const events: string[] = [];
  let sink: ((message: DaemonToKiosk) => void) | null = null;
  let labels: DialLabelSet | null = null;
  const seat = createPageSeat(
    {
      setSink: (next) => {
        sink = next;
      },
    },
    {
      setLabels: (next) => {
        labels = next;
      },
    },
    { offScreen: () => events.push("ringing stopped") },
  );
  return { seat, events, sink: () => sink, labels: () => labels };
}

const send = () => {};

describe("createPageSeat", () => {
  test("a page that dies leaves an empty Dial and no ringing behind", () => {
    const { seat, events, sink, labels } = frame();
    seat.taken(1, send);
    events.length = 0;
    seat.left(1);
    expect(labels()).toEqual(BLANK_DIAL_LABELS);
    expect(sink()).toBeNull();
    expect(events).toEqual(["ringing stopped"]);
  });

  test("an old page closing late touches nothing of the new one", () => {
    const { seat, events, sink, labels } = frame();
    seat.taken(1, send);
    seat.taken(2, send);
    events.length = 0;
    seat.left(1);
    expect(labels()).toBeNull();
    expect(sink()).toBe(send);
    expect(events).toEqual([]);
  });

  test("a new page starts without the call of the one before", () => {
    const { seat, events } = frame();
    seat.taken(1, send);
    events.length = 0;
    seat.taken(2, send);
    expect(events).toEqual(["ringing stopped"]);
  });
});
