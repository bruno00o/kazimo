import type { ActivitySummary, Contact, DaemonToKiosk, HistoryMessage, KioskReply } from "@kazimo/shared";
import { Layer } from "effect";
import { KioskBridge } from "../src/bridge";

export const BENCH_CONTACTS = [
  { userId: "@ana:bench.invalid", displayName: "Ana", roomId: "!ana:bench.invalid" },
  { userId: "@rui:bench.invalid", displayName: "Rui", roomId: "!rui:bench.invalid" },
] as const satisfies readonly Contact[];

export type BenchContactName = (typeof BENCH_CONTACTS)[number]["displayName"];

const HOUR_MS = 3_600_000;

export interface BenchMessage {
  readonly from: BenchContactName;
  readonly body: string;
}

export interface BenchSetup {
  readonly missedFrom?: BenchContactName;
  readonly unread?: BenchMessage;
  readonly ringingFrom?: BenchContactName;
  readonly history?: readonly BenchMessage[];
}

const contactNamed = (name: BenchContactName) =>
  BENCH_CONTACTS.find((contact) => contact.displayName === name) as Contact;

export const roomOf = (name: BenchContactName) => contactNamed(name).roomId;

export const nameOfRoom = (roomId: string): string | null =>
  BENCH_CONTACTS.find((contact) => contact.roomId === roomId)?.displayName ?? null;

const activityFor = (setup: BenchSetup, now: number): ActivitySummary => ({
  unread: setup.unread
    ? [
        {
          userId: contactNamed(setup.unread.from).userId,
          from: setup.unread.from,
          kind: "text",
          body: setup.unread.body,
          timestamp: now - HOUR_MS,
        },
      ]
    : [],
  missed: setup.missedFrom
    ? [
        {
          userId: contactNamed(setup.missedFrom).userId,
          from: setup.missedFrom,
          timestamp: now - 2 * HOUR_MS,
        },
      ]
    : [],
  ringing: setup.ringingFrom ? { from: setup.ringingFrom } : null,
});

const historyFor = (setup: BenchSetup, roomId: string, now: number): HistoryMessage[] =>
  (setup.history ?? [])
    .filter((message) => roomOf(message.from) === roomId)
    .map((message, index) => ({
      from: message.from,
      kind: "text",
      body: message.body,
      timestamp: now - (index + 1) * HOUR_MS,
    }));

export const makeFakeBridge = () => {
  let setup: BenchSetup = {};
  let activity = activityFor(setup, Date.now());
  let sent: DaemonToKiosk[] = [];

  const reply = (message: DaemonToKiosk): KioskReply | null => {
    if (message.type === "history-request") {
      return { type: "history", id: message.id, messages: historyFor(setup, message.roomId, Date.now()) };
    }
    if (message.type === "show-photos") {
      const from = message.userId
        ? (BENCH_CONTACTS.find((contact) => contact.userId === message.userId)?.displayName ?? null)
        : "Ana";
      return {
        type: "photos-result",
        id: message.id,
        result: { shown: 1, from, timestamp: Date.now() - HOUR_MS },
      };
    }
    return null;
  };

  const layer = Layer.succeed(
    KioskBridge,
    KioskBridge.of({
      activity: () => activity,
      setActivity: (next) => {
        activity = next;
      },
      clearActivity: (what) => {
        activity = { ...activity, [what]: [] };
      },
      contacts: () => [...BENCH_CONTACTS],
      setContacts: () => undefined,
      ringDevices: () => ({}),
      setRingDevices: () => undefined,
      send: (message) => {
        sent.push(message);
        return true;
      },
      request: (build) => {
        const message = build(0);
        sent.push(message);
        return Promise.resolve(reply(message));
      },
      resolveRequest: () => undefined,
      setSink: () => undefined,
    }),
  );

  return {
    layer,
    reset: (next: BenchSetup) => {
      setup = next;
      activity = activityFor(next, Date.now());
      sent = [];
    },
    takeSent: () => {
      const taken = sent;
      sent = [];
      return taken;
    },
  };
};
