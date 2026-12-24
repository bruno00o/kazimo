import {
  type ClientLike,
  makeWidgetDriver,
  type WidgetCapabilities,
  WidgetEventFilter,
} from "@unomed/react-native-matrix-sdk";
import { KEY_EVENT_TYPE, KEY_WIDGET_ID, type KeyDriver } from "./call-keys";

const WIDGET_URL = "https://kazimo.local/call-keys";

export const openKeyDriver = (client: ClientLike, roomId: string): KeyDriver => {
  const room = client.getRoom(roomId);
  if (!room) throw new Error("no room for the key channel");

  const { driver, handle } = makeWidgetDriver({
    widgetId: KEY_WIDGET_ID,
    initAfterContentLoad: false,
    rawUrl: WIDGET_URL,
  });

  const keyFilter = new WidgetEventFilter.ToDevice({ eventType: KEY_EVENT_TYPE });
  const capabilities: WidgetCapabilities = {
    read: [keyFilter],
    send: [keyFilter],
    requiresClient: false,
    updateDelayedEvent: false,
    sendDelayedEvent: false,
    downloadFiles: false,
  };

  return {
    run: (signal) => driver.run(room, { acquireCapabilities: () => capabilities }, { signal }),
    send: (message, signal) => handle.send(message, { signal }),
    receive: (signal) => handle.recv({ signal }),
  };
};
