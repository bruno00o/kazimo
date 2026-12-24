import {
  ClientEvent,
  type MatrixClient,
  type MatrixEvent,
  type Room,
  RoomEvent,
  RoomStateEvent,
  UpdateDelayedEventAction,
} from "matrix-js-sdk";
import {
  ClientWidgetApi,
  type IRoomEvent,
  type IWidgetApiRequest,
  Widget,
  type WidgetApiToWidgetAction,
} from "matrix-widget-api";
import { KioskWidgetDriver } from "./driver";

export interface CallHostConfig {
  userId: string;
  deviceId: string;
  homeserverUrl: string;
  lang: string;
}

export type CallIntent = "join_existing_dm" | "start_call_dm";

const ACK_ACTIONS = ["io.element.device_mute", "io.element.tile_layout", "io.element.join"];

const CLOSE_AFTER_HANGUP_CEILING_MS = 3000;

export const WAITING_CLASS = "call-waiting";

export const RTC_MEMBER_TYPES = new Set([
  "org.matrix.msc3401.call.member",
  "m.rtc.member",
  "io.element.rtc.member",
]);

export const orphanedDelayIds = (
  scheduled: readonly { delay_id?: unknown; room_id?: unknown; type?: unknown }[],
  roomId: string,
): string[] =>
  scheduled
    .filter(
      (event) =>
        event.room_id === roomId && typeof event.type === "string" && RTC_MEMBER_TYPES.has(event.type),
    )
    .map((event) => event.delay_id)
    .filter((delayId): delayId is string => typeof delayId === "string");

export class CallHost {
  private api: ClientWidgetApi | null = null;
  private iframe: HTMLIFrameElement | null = null;
  private teardown: Array<() => void> = [];
  private leaving: Promise<void> | null = null;

  constructor(
    private readonly client: MatrixClient,
    private config: CallHostConfig,
  ) {}

  setLang(lang: string): void {
    this.config = { ...this.config, lang };
  }

  get active(): boolean {
    return this.iframe !== null;
  }

  mount(
    roomId: string,
    container: HTMLElement,
    onEnded: () => void,
    intent: CallIntent = "join_existing_dm",
  ): void {
    this.unmount();
    void this.purgeOrphanedLeaves(roomId);

    const iframe = document.createElement("iframe");
    iframe.allow = "camera; microphone; autoplay; display-capture; clipboard-write;";
    iframe.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0;";
    iframe.className = intent === "start_call_dm" ? WAITING_CLASS : "";
    iframe.src = this.callUrl(roomId, intent);
    this.iframe = iframe;
    container.appendChild(iframe);

    const widget = new Widget({
      id: "kazimo-call",
      creatorUserId: this.config.userId,
      type: "m.custom",
      url: iframe.src,
      waitForIframeLoad: false,
    });
    const api = new ClientWidgetApi(widget, iframe, new KioskWidgetDriver(this.client, roomId));
    api.setViewedRoomId(roomId);
    this.api = api;

    let contentLoaded = false;
    api.on("action:content_loaded", (ev: CustomEvent<IWidgetApiRequest>) => {
      if (!contentLoaded) {
        contentLoaded = true;
        return;
      }
      ev.preventDefault();
      api.transport.reply(ev.detail, {});
    });

    for (const action of ACK_ACTIONS) {
      api.on(`action:${action}`, (ev: CustomEvent<IWidgetApiRequest>) => {
        ev.preventDefault();
        api.transport.reply(ev.detail, {});
      });
    }

    for (const action of ["im.vector.hangup", "io.element.close"]) {
      api.on(`action:${action}`, (ev: CustomEvent<IWidgetApiRequest>) => {
        ev.preventDefault();
        api.transport.reply(ev.detail, {});
        this.unmount();
        onEnded();
      });
    }

    const onTimeline = (event: MatrixEvent, eventRoom?: Room) => {
      if (eventRoom?.roomId !== roomId) return;
      void this.client
        .decryptEventIfNeeded(event)
        .then(() => api.feedEvent(event.getEffectiveEvent() as unknown as IRoomEvent, roomId))
        .catch(() => {});
    };
    this.client.on(RoomEvent.Timeline, onTimeline);
    this.teardown.push(() => this.client.removeListener(RoomEvent.Timeline, onTimeline));

    const onStateEvent = (event: MatrixEvent) => {
      if (event.getRoomId() !== roomId || event.getStateKey() === undefined) return;
      void api.feedStateUpdate(event.getEffectiveEvent() as unknown as IRoomEvent).catch(() => {});
    };
    this.client.on(RoomStateEvent.Events, onStateEvent);
    this.teardown.push(() => this.client.removeListener(RoomStateEvent.Events, onStateEvent));

    const onToDevice = (event: MatrixEvent) => {
      void api
        .feedToDevice(event.getEffectiveEvent() as unknown as IRoomEvent, event.isEncrypted())
        .catch((error) => console.error("feedToDevice failed", error));
    };
    this.client.on(ClientEvent.ToDeviceEvent, onToDevice);
    this.teardown.push(() => this.client.removeListener(ClientEvent.ToDeviceEvent, onToDevice));

    let unmuted = false;
    const onOwnMembership = (event: MatrixEvent) => {
      if (unmuted || event.getRoomId() !== roomId) return;
      if (!RTC_MEMBER_TYPES.has(event.getType())) return;
      if (event.getSender() !== this.config.userId) return;
      if (Object.keys(event.getContent()).length === 0) return;
      unmuted = true;
      void api.transport
        .send("io.element.device_mute" as WidgetApiToWidgetAction, {
          audio_enabled: true,
          video_enabled: true,
        })
        .catch(() => {});
    };
    this.client.on(RoomStateEvent.Events, onOwnMembership);
    this.teardown.push(() => this.client.removeListener(RoomStateEvent.Events, onOwnMembership));
  }

  reveal(): void {
    if (this.iframe) this.iframe.className = "";
  }

  hangup(): Promise<void> {
    if (!this.api) {
      this.unmount();
      return Promise.resolve();
    }
    this.leaving ??= this.leave(this.api);
    return this.leaving;
  }

  private async leave(api: ClientWidgetApi): Promise<void> {
    await new Promise<void>((closed) => {
      const ceiling = setTimeout(closed, CLOSE_AFTER_HANGUP_CEILING_MS);
      this.teardown.push(() => {
        clearTimeout(ceiling);
        closed();
      });
      api.transport.send("im.vector.hangup" as WidgetApiToWidgetAction, {}).catch(() => closed());
    });
    if (this.api === api) this.unmount();
  }

  private unmount(): void {
    const { iframe, api, teardown } = this;
    this.iframe = null;
    this.api = null;
    this.teardown = [];
    this.leaving = null;
    iframe?.remove();
    for (const cleanup of teardown) cleanup();
    api?.stop();
  }

  private async purgeOrphanedLeaves(roomId: string): Promise<void> {
    try {
      let fromToken: string | undefined;
      do {
        const info = await this.client._unstable_getDelayedEvents("scheduled", undefined, fromToken);
        for (const delayId of orphanedDelayIds(info.scheduled ?? [], roomId)) {
          await this.client
            ._unstable_updateDelayedEvent(delayId, UpdateDelayedEventAction.Cancel)
            .catch(() => {});
        }
        fromToken = info.next_batch;
      } while (fromToken);
    } catch {}
  }

  private callUrl(roomId: string, intent: CallIntent): string {
    const encrypted = this.client.getRoom(roomId)?.hasEncryptionStateEvent() ?? false;
    const params = new URLSearchParams({
      widgetId: "kazimo-call",
      parentUrl: `${window.location.origin}/`,
      userId: this.config.userId,
      deviceId: this.config.deviceId,
      roomId,
      baseUrl: this.config.homeserverUrl,
      intent,
      header: "none",
      showControls: "false",
      hideScreensharing: "true",
      confineToRoom: "true",
      perParticipantE2EE: String(encrypted),
      waitForCallPickup: "false",
      lang: this.config.lang,
    });
    if (intent === "start_call_dm") params.set("autoLeave", "false");
    return `/call/index.html?${params.toString()}`;
  }
}
