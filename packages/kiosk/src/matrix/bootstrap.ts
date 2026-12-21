import {
  CONTACT_EVENT_TYPE,
  CONTROL_ADMIN_POWER_LEVEL,
  CONTROL_EVENT_TYPE,
  type FrameBootstrap,
  type FrameSettings,
  frameSettingsOf,
  frameSettingsWith,
  SETTINGS_EVENT_TYPE,
  SETTINGS_STATE_KEY,
} from "@kazimo/shared";
import { type ICreateRoomOpts, Preset, Visibility } from "matrix-js-sdk";

export const CONTROL_ROOM_NAME = "Kazimo";

export const controlRoomCreation = (bootstrap: FrameBootstrap | null): ICreateRoomOpts => ({
  preset: Preset.TrustedPrivateChat,
  visibility: Visibility.Private,
  name: CONTROL_ROOM_NAME,
  ...(bootstrap ? { invite: [bootstrap.adminUserId] } : {}),
  initial_state: [
    { type: CONTROL_EVENT_TYPE, state_key: "", content: {} },
    ...(bootstrap?.lang
      ? [
          {
            type: SETTINGS_EVENT_TYPE,
            state_key: SETTINGS_STATE_KEY,
            content: frameSettingsWith({}, { lang: bootstrap.lang }),
          },
        ]
      : []),
  ],
  power_level_content_override: {
    events: {
      [CONTACT_EVENT_TYPE]: CONTROL_ADMIN_POWER_LEVEL,
      [SETTINGS_EVENT_TYPE]: CONTROL_ADMIN_POWER_LEVEL,
    },
  },
});

export const settingsChanged = (previous: FrameSettings | null, content: unknown): FrameSettings | null => {
  const next = frameSettingsOf(content);
  return previous && previous.lang === next.lang ? null : next;
};
