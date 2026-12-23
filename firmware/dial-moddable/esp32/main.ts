import Poco from "commodetto/Poco";
import config from "mc/config";
import Timer from "timer";
import * as usb from "usbcdc";
import { DialApp } from "app";
import { Hardware } from "hardware";
import { pace } from "pace";
import { STYLES, type Style } from "protocol";
import { DialView, SCREEN_SIZE } from "view";

const LOOP_INTERVAL_MS = 2;
const STRIP_LINES = 16;
const DISPLAY_LIST_BYTES = 6144;

const configured = (config as { style?: string }).style;
const style: Style = STYLES.find((candidate) => candidate === configured) ?? "rows";

usb.begin();
const poco = new Poco(screen, { displayListLength: DISPLAY_LIST_BYTES, pixels: SCREEN_SIZE * STRIP_LINES });
const view = new DialView(poco);
const app = new DialApp(
  view,
  poco,
  { send: usb.write, now: usb.uptime, micros: usb.micros, memory: usb.memory, screen: (on) => hardware.screen(on) },
  style,
);
const hardware = new Hardware(app, usb.uptime());
app.start();

pace(Timer, () => {
  const now = usb.uptime();
  for (let line = usb.readLine(); line !== undefined; line = usb.readLine()) {
    try {
      app.receive(line, now);
    } catch {
      continue;
    }
  }
  hardware.poll(now);
  app.tick(now);
}, LOOP_INTERVAL_MS);
