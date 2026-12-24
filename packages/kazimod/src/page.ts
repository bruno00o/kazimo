import type { DaemonToKiosk } from "@kazimo/shared";
import type { KioskBridgeApi } from "./bridge";
import { BLANK_DIAL_LABELS, type DialApi } from "./dial";
import type { CallRinger } from "./ring";

export interface PageSeat {
  readonly taken: (id: number, send: (message: DaemonToKiosk) => void) => void;
  readonly left: (id: number) => void;
}

export const createPageSeat = (
  bridge: Pick<KioskBridgeApi, "setSink">,
  dial: Pick<DialApi, "setLabels">,
  ringer: Pick<CallRinger, "offScreen">,
): PageSeat => {
  let owner: number | null = null;
  return {
    taken: (id, send) => {
      owner = id;
      ringer.offScreen();
      bridge.setSink(send);
    },
    left: (id) => {
      if (owner !== id) return;
      owner = null;
      ringer.offScreen();
      bridge.setSink(null);
      dial.setLabels(BLANK_DIAL_LABELS);
    },
  };
};
