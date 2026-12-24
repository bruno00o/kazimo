import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from "bun:test";
import type { MatrixClient } from "matrix-js-sdk";
import type { IWidgetApiRequest } from "matrix-widget-api";
import { CallHost, type CallIntent, orphanedDelayIds, WAITING_CLASS } from "./call";

const ROOM = "!room:example.org";
const ORIGIN = "http://localhost:8080";
const WIDGET_ID = "kazimo-call";
const EC_LEFT_CALL_SOUND_MS = 936;

class FakeIframe {
  allow = "";
  className = "";
  style = { cssText: "" };
  removed = false;
  readonly posted: IWidgetApiRequest[] = [];
  readonly contentWindow = { postMessage: (message: IWidgetApiRequest) => this.posted.push(message) };
  private url = "";

  get src(): string {
    return this.url;
  }

  set src(value: string) {
    this.url = new URL(value, ORIGIN).href;
  }

  addEventListener(): void {}

  remove(): void {
    this.removed = true;
  }

  request(action: string): IWidgetApiRequest {
    const found = this.posted.find((message) => message.action === action && !("response" in message));
    if (!found) throw new Error(`no ${action} request sent to the widget`);
    return found;
  }
}

const fakeClient = {
  on: () => {},
  removeListener: () => {},
  getRoom: () => null,
  _unstable_getDelayedEvents: async () => ({ scheduled: [] }),
} as unknown as MatrixClient;

const fromWidget = (data: object) => globalThis.dispatchEvent(new MessageEvent("message", { data }));

const reply = (request: IWidgetApiRequest, response: object) => fromWidget({ ...request, response });

let widgetRequests = 0;
const widgetSends = (action: string) => {
  widgetRequests += 1;
  fromWidget({
    api: "fromWidget",
    widgetId: WIDGET_ID,
    requestId: `widget-${widgetRequests}`,
    action,
    data: {},
  });
};

const iframes: FakeIframe[] = [];

const mounted = (onEnded: () => void = () => {}, intent?: CallIntent) => {
  const host = new CallHost(fakeClient, {
    userId: "@kazimo:example.org",
    deviceId: "DEVICE",
    homeserverUrl: "https://example.org",
    lang: "pt-PT",
  });
  host.mount(ROOM, { appendChild: () => {} } as unknown as HTMLElement, onEnded, intent);
  return { host, iframe: iframes.at(-1) as FakeIframe };
};

beforeEach(() => {
  iframes.length = 0;
  globalThis.document = {
    createElement: () => {
      const iframe = new FakeIframe();
      iframes.push(iframe);
      return iframe;
    },
  } as unknown as Document;
  globalThis.window = { location: { origin: ORIGIN } } as unknown as Window & typeof globalThis;
  spyOn(console, "log").mockImplementation(() => {});
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  Reflect.deleteProperty(globalThis, "document");
  Reflect.deleteProperty(globalThis, "window");
});

describe("CallHost hangup", () => {
  test("a hangup acknowledged but never followed by a close frees the host within 3 s", async () => {
    const { host, iframe } = mounted();
    const done = host.hangup();
    reply(iframe.request("im.vector.hangup"), {});
    jest.advanceTimersByTime(EC_LEFT_CALL_SOUND_MS);
    expect(host.active).toBe(true);
    jest.advanceTimersByTime(3000 - EC_LEFT_CALL_SOUND_MS);
    await done;
    expect(host.active).toBe(false);
    expect(iframe.removed).toBe(true);
  });

  test("the close Element Call sends after its leave sound frees the host and ends the call once", async () => {
    let ended = 0;
    const { host, iframe } = mounted(() => ended++);
    const done = host.hangup();
    reply(iframe.request("im.vector.hangup"), {});
    jest.advanceTimersByTime(EC_LEFT_CALL_SOUND_MS);
    widgetSends("io.element.close");
    await done;
    expect(host.active).toBe(false);
    expect(iframe.removed).toBe(true);
    expect(ended).toBe(1);
  });

  test("a hangup the widget refuses frees the host at once", async () => {
    const { host, iframe } = mounted();
    const done = host.hangup();
    reply(iframe.request("im.vector.hangup"), { error: { message: "unsupported" } });
    await done;
    expect(host.active).toBe(false);
  });

  test("a hangup that cannot even be sent frees the host at once", async () => {
    const { host, iframe } = mounted();
    iframe.contentWindow.postMessage = () => {
      throw new Error("window gone");
    };
    spyOn(console, "error").mockImplementation(() => {});
    await host.hangup();
    expect(host.active).toBe(false);
    expect(iframe.removed).toBe(true);
  });

  test("a call that failed halfway through its mount can still be closed", async () => {
    const host = new CallHost(fakeClient, {
      userId: "@kazimo:example.org",
      deviceId: "DEVICE",
      homeserverUrl: "https://example.org",
      lang: "en",
    });
    const container = {
      appendChild: () => {
        throw new Error("no container");
      },
    } as unknown as HTMLElement;
    expect(() => host.mount(ROOM, container, () => {})).toThrow("no container");
    expect(host.active).toBe(true);
    await host.hangup();
    expect(host.active).toBe(false);
    expect(iframes.at(-1)?.removed).toBe(true);
  });

  test("a listener that breaks on the way out does not keep the camera open", async () => {
    const breaking = {
      ...fakeClient,
      removeListener: () => {
        throw new Error("listener lost");
      },
    } as unknown as MatrixClient;
    const host = new CallHost(breaking, {
      userId: "@kazimo:example.org",
      deviceId: "DEVICE",
      homeserverUrl: "https://example.org",
      lang: "en",
    });
    host.mount(ROOM, { appendChild: () => {} } as unknown as HTMLElement, () => {});
    const iframe = iframes.at(-1) as FakeIframe;
    const done = host.hangup().catch(() => {});
    jest.advanceTimersByTime(3000);
    await done;
    expect(iframe.removed).toBe(true);
    expect(host.active).toBe(false);
  });

  test("pressing hangup again while waiting sends a single hangup", async () => {
    const { host, iframe } = mounted();
    const first = host.hangup();
    const second = host.hangup();
    expect(second).toBe(first);
    expect(iframe.posted.filter((message) => message.action === "im.vector.hangup")).toHaveLength(1);
    jest.advanceTimersByTime(3000);
    await first;
    expect(host.active).toBe(false);
  });

  test("mounting a call replaces a host still active", async () => {
    let staleEnded = 0;
    const { host, iframe: stale } = mounted(() => staleEnded++);
    host.mount(ROOM, { appendChild: () => {} } as unknown as HTMLElement, () => {});
    const fresh = iframes.at(-1) as FakeIframe;
    expect(fresh).not.toBe(stale);
    expect(stale.removed).toBe(true);
    expect(host.active).toBe(true);
    const done = host.hangup();
    expect(fresh.request("im.vector.hangup")).toBeDefined();
    expect(stale.posted.some((message) => message.action === "im.vector.hangup")).toBe(false);
    jest.advanceTimersByTime(3000);
    await done;
    expect(staleEnded).toBe(0);
  });
});

describe("an outgoing call", () => {
  test("never lets Element Call give up on its own after 30 s", () => {
    const { host, iframe } = mounted(() => {}, "start_call_dm");
    const params = new URL(iframe.src).searchParams;
    expect(params.get("intent")).toBe("start_call_dm");
    expect(params.get("waitForCallPickup")).toBe("false");
    expect(params.get("autoLeave")).toBe("false");
    expect(host.active).toBe(true);
  });

  test("an answered call still lets Element Call leave with the caller", () => {
    const { iframe } = mounted(() => {}, "join_existing_dm");
    expect(new URL(iframe.src).searchParams.has("autoLeave")).toBe(false);
  });

  test("the embedded Element Call reads both parameters after the intent", async () => {
    const assets = new URL("../../node_modules/@element-hq/element-call-embedded/dist/", import.meta.url);
    const page = await Bun.file(new URL("index.html", assets)).text();
    const script = page.match(/assets\/index-[\w-]+\.js/)?.[0] ?? "";
    const bundle = await Bun.file(new URL(script, assets)).text();
    expect(bundle).toMatch(/waitForCallPickup:\w+\.getFlag\(`waitForCallPickup`\)/);
    expect(bundle).toMatch(/autoLeaveWhenOthersLeft:\w+\.getFlag\(`autoLeave`\)/);
  });

  test("stays hidden until someone is there, an answered one shows at once", () => {
    const outgoing = mounted(() => {}, "start_call_dm");
    expect(outgoing.iframe.className).toBe(WAITING_CLASS);
    outgoing.host.reveal();
    expect(outgoing.iframe.className).toBe("");
    const answered = mounted(() => {}, "join_existing_dm");
    expect(answered.iframe.className).toBe("");
  });
});

describe("orphanedDelayIds", () => {
  test("keeps scheduled rtc member events for the room", () => {
    const scheduled = [
      { delay_id: "a", room_id: ROOM, type: "m.rtc.member" },
      { delay_id: "b", room_id: ROOM, type: "org.matrix.msc3401.call.member" },
      { delay_id: "c", room_id: ROOM, type: "io.element.rtc.member" },
    ];
    expect(orphanedDelayIds(scheduled, ROOM)).toEqual(["a", "b", "c"]);
  });

  test("ignores other rooms and other event types", () => {
    const scheduled = [
      { delay_id: "a", room_id: "!other:example.org", type: "m.rtc.member" },
      { delay_id: "b", room_id: ROOM, type: "m.room.message" },
    ];
    expect(orphanedDelayIds(scheduled, ROOM)).toEqual([]);
  });

  test("drops malformed entries", () => {
    const scheduled = [
      { room_id: ROOM, type: "m.rtc.member" },
      { delay_id: 7, room_id: ROOM, type: "m.rtc.member" },
      { delay_id: "ok", room_id: ROOM, type: "m.rtc.member" },
      { delay_id: "x", room_id: ROOM },
    ];
    expect(orphanedDelayIds(scheduled, ROOM)).toEqual(["ok"]);
  });

  test("empty list yields nothing", () => {
    expect(orphanedDelayIds([], ROOM)).toEqual([]);
  });
});
