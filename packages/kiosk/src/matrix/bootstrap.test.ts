import { describe, expect, test } from "bun:test";
import { CONTACT_EVENT_TYPE, CONTROL_EVENT_TYPE, SETTINGS_EVENT_TYPE } from "@kazimo/shared";
import { controlRoomCreation, settingsChanged } from "./bootstrap";

const ADMIN = "@admin:example.org";

describe("control room creation", () => {
  test("an enrolled frame invites its admin with the chosen language", () => {
    const options = controlRoomCreation({ adminUserId: ADMIN, lang: "pt-PT" });
    expect(options.invite).toEqual([ADMIN]);
    expect(options.initial_state).toEqual([
      { type: CONTROL_EVENT_TYPE, state_key: "", content: {} },
      { type: SETTINGS_EVENT_TYPE, state_key: "", content: { lang: "pt-PT" } },
    ]);
    expect(options.power_level_content_override).toEqual({
      events: { [CONTACT_EVENT_TYPE]: 100, [SETTINGS_EVENT_TYPE]: 100 },
    });
  });

  test("never lists users, since room version 12 rejects the creator in power level users", () => {
    const override = controlRoomCreation({ adminUserId: ADMIN, lang: "fr-FR" }).power_level_content_override;
    expect(override?.users).toBeUndefined();
  });

  test("without a chosen language no settings are written", () => {
    const options = controlRoomCreation({ adminUserId: ADMIN, lang: null });
    expect(options.initial_state).toEqual([{ type: CONTROL_EVENT_TYPE, state_key: "", content: {} }]);
  });

  test("the code pairing path invites nobody up front", () => {
    const options = controlRoomCreation(null);
    expect(options.invite).toBeUndefined();
    expect(options.power_level_content_override).toEqual({
      events: { [CONTACT_EVENT_TYPE]: 100, [SETTINGS_EVENT_TYPE]: 100 },
    });
  });
});

describe("settings changes", () => {
  test("reports the first reading and real changes only", () => {
    expect(settingsChanged(null, undefined)).toEqual({ lang: null });
    expect(settingsChanged({ lang: null }, { lang: "fr-FR" })).toEqual({ lang: "fr-FR" });
    expect(settingsChanged({ lang: "fr-FR" }, { lang: "fr-FR", wakeWord: "later" })).toBeNull();
  });
});
