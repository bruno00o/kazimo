import { describe, expect, test } from "bun:test";
import { createCallScreens } from "./call-screens";

const ROOM = "!room:kazimo.test";
const CALL = { roomId: ROOM, title: "Vovo" };

const harness = () => {
  const log: string[] = [];
  const screens = createCallScreens(({ roomId, fromFrame }) => log.push(`open ${roomId} ${fromFrame}`));
  const mount = () => screens.register(ROOM, () => log.push("dismiss"));
  return { log, screens, mount };
};

describe("createCallScreens", () => {
  test("opens an answered call once the app can navigate", () => {
    const { log, screens } = harness();
    screens.answer(CALL, true);
    expect(log).toEqual([]);
    screens.setRoutable(true);
    screens.setRoutable(true);
    expect(log).toEqual([`open ${ROOM} true`]);
  });

  test("a call hung up while the app starts never opens", () => {
    const { log, screens } = harness();
    screens.answer(CALL, true);
    screens.close(ROOM);
    screens.setRoutable(true);
    expect(log).toEqual([]);
  });

  test("a call hung up while its screen is opening closes as soon as it mounts", () => {
    const { log, screens, mount } = harness();
    screens.setRoutable(true);
    screens.answer(CALL, false);
    screens.close(ROOM);
    expect(log).toEqual([`open ${ROOM} false`]);
    mount();
    expect(log).toEqual([`open ${ROOM} false`, "dismiss"]);
  });

  test("a mounted call closes when it ends and the next one is not affected", () => {
    const { log, screens, mount } = harness();
    screens.setRoutable(true);
    screens.answer(CALL, true);
    const { unregister } = mount();
    screens.close(ROOM);
    unregister();
    screens.close(ROOM);
    expect(log).toEqual([`open ${ROOM} true`, "dismiss"]);
    screens.answer(CALL, true);
    mount();
    expect(log).toEqual([`open ${ROOM} true`, "dismiss", `open ${ROOM} true`]);
  });

  test("only the last screen of a room may end its call", () => {
    const { log, screens, mount } = harness();
    const first = mount();
    expect(first.isCurrent()).toBe(true);
    const second = screens.register(ROOM, () => log.push("dismiss the second"));
    expect(first.isCurrent()).toBe(false);
    expect(second.isCurrent()).toBe(true);
    first.unregister();
    screens.close(ROOM);
    expect(log).toEqual(["dismiss the second"]);
    second.unregister();
    expect(first.isCurrent()).toBe(false);
  });
});
