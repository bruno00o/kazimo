import type { DialButton, DialButtonKind } from "dial";

interface DigitalPin {
  read(): number;
  write(value: number): void;
}

interface DigitalConstructor {
  new (options: { pin: number; mode: number }): DigitalPin;
  readonly Input: number;
  readonly InputPullUp: number;
  readonly Output: number;
}

interface Counter {
  read(): number;
}

declare const device: {
  readonly io: { readonly Digital: DigitalConstructor };
  readonly pin: { readonly buttonA: number };
  readonly peripheral: {
    readonly RotaryEncoder: new (options: object) => Counter;
  };
};

const PIN_POWER_HOLD = 46;
const PIN_BACKLIGHT = 9;
const PIN_BUZZER = 3;
const PIN_BUTTON_GREEN = 1;
const PIN_BUTTON_MAGENTA = 2;
const WHEEL_COUNTS_PER_DETENT = 4;
const WHEEL_DIRECTION = -1;
const BUTTON_DEBOUNCE_MS = 30;
const MAINTENANCE_HOLD_MS = 5000;

export interface HardwareEvents {
  wheel(direction: 1 | -1): void;
  button(name: DialButton, kind: DialButtonKind): void;
  maintenance(): void;
}

class Debounced {
  private readonly io: DigitalPin;
  pressed = false;
  private candidate = false;
  private since: number;

  constructor(pin: number, now: number) {
    const { Digital } = device.io;
    this.io = new Digital({ pin, mode: Digital.InputPullUp });
    this.since = now;
  }

  update(now: number): boolean {
    const raw = this.io.read() === 0;
    if (raw !== this.candidate) {
      this.candidate = raw;
      this.since = now;
      return false;
    }
    if (raw === this.pressed || now - this.since < BUTTON_DEBOUNCE_MS) return false;
    this.pressed = raw;
    return true;
  }
}

export class Hardware {
  private readonly powerHold: DigitalPin;
  private readonly buzzer: DigitalPin;
  private readonly encoder: Counter;
  private readonly green: Debounced;
  private readonly magenta: Debounced;
  private readonly center: Debounced;
  private lastCount: number;
  private accumulator = 0;
  private centerSince = 0;
  private maintenanceFired = false;
  private backlight: DigitalPin | null = null;

  constructor(
    private readonly events: HardwareEvents,
    now: number,
  ) {
    const { Digital } = device.io;
    this.powerHold = new Digital({ pin: PIN_POWER_HOLD, mode: Digital.Output });
    this.powerHold.write(1);
    this.buzzer = new Digital({ pin: PIN_BUZZER, mode: Digital.Output });
    this.buzzer.write(0);
    this.encoder = new device.peripheral.RotaryEncoder({});
    this.lastCount = this.encoder.read();
    this.green = new Debounced(PIN_BUTTON_GREEN, now);
    this.magenta = new Debounced(PIN_BUTTON_MAGENTA, now);
    this.center = new Debounced(device.pin.buttonA, now);
  }

  screen(on: boolean) {
    if (!this.backlight && on) return;
    const { Digital } = device.io;
    this.backlight ??= new Digital({ pin: PIN_BACKLIGHT, mode: Digital.Output });
    this.backlight.write(on ? 1 : 0);
  }

  poll(now: number) {
    this.pollWheel();
    if (this.green.update(now)) this.events.button("green", this.green.pressed ? "press" : "release");
    if (this.magenta.update(now)) this.events.button("magenta", this.magenta.pressed ? "press" : "release");
    this.pollMaintenance(now);
  }

  private pollWheel() {
    const count = this.encoder.read();
    const delta = count - this.lastCount;
    if (delta === 0) return;
    this.lastCount = count;
    this.accumulator += delta;
    while (this.accumulator >= WHEEL_COUNTS_PER_DETENT) {
      this.events.wheel(WHEEL_DIRECTION);
      this.accumulator -= WHEEL_COUNTS_PER_DETENT;
    }
    while (this.accumulator <= -WHEEL_COUNTS_PER_DETENT) {
      this.events.wheel(-WHEEL_DIRECTION as 1 | -1);
      this.accumulator += WHEEL_COUNTS_PER_DETENT;
    }
  }

  private pollMaintenance(now: number) {
    if (this.center.update(now) && this.center.pressed) {
      this.centerSince = now;
      this.maintenanceFired = false;
    }
    if (!this.center.pressed || this.maintenanceFired) return;
    if (now - this.centerSince < MAINTENANCE_HOLD_MS) return;
    this.maintenanceFired = true;
    this.events.maintenance();
  }
}
