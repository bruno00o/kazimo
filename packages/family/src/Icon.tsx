import { SymbolView, type SymbolViewProps } from "expo-symbols";
import type { ColorValue } from "react-native";

const DEFAULT_SIZE = 24;

const catalog = {
  back: { ios: "chevron.left", android: "arrow_back" },
  forward: { ios: "chevron.right", android: "chevron_right" },
  send: { ios: "arrow.up", android: "arrow_upward" },
  phone: { ios: "phone.fill", android: "call" },
  video: { ios: "video.fill", android: "videocam" },
  hangUp: { ios: "phone.down.fill", android: "call_end" },
  mic: { ios: "mic.fill", android: "mic" },
  micOff: { ios: "mic.slash.fill", android: "mic_off" },
  camera: { ios: "video.fill", android: "videocam" },
  cameraOff: { ios: "video.slash.fill", android: "videocam_off" },
  flipCamera: { ios: "arrow.triangle.2.circlepath.camera.fill", android: "cameraswitch" },
  speaker: { ios: "speaker.wave.2.fill", android: "volume_up" },
  lock: { ios: "lock.fill", android: "lock" },
  muted: { ios: "bell.slash.fill", android: "notifications_off" },
  unmuted: { ios: "bell.fill", android: "notifications" },
  sent: { ios: "checkmark", android: "check" },
  failed: { ios: "exclamationmark.circle.fill", android: "error" },
  photo: { ios: "photo.fill", android: "image" },
  close: { ios: "xmark", android: "close" },
  frame: { ios: "photo.artframe", android: "wallpaper" },
  compose: { ios: "square.and.pencil", android: "edit_square" },
  add: { ios: "plus", android: "add" },
  remove: { ios: "minus.circle.fill", android: "remove_circle" },
  group: { ios: "person.2.fill", android: "group" },
  leave: { ios: "rectangle.portrait.and.arrow.right", android: "logout" },
  key: { ios: "key.horizontal.fill", android: "key" },
  copy: { ios: "doc.on.doc", android: "content_copy" },
  copied: { ios: "checkmark", android: "check" },
  share: { ios: "square.and.arrow.up", android: "share" },
  paste: { ios: "doc.on.clipboard", android: "content_paste" },
  offline: { ios: "wifi.slash", android: "wifi_off" },
  search: { ios: "magnifyingglass", android: "search" },
  keyboard: { ios: "keyboard", android: "keyboard" },
  selected: { ios: "checkmark.circle.fill", android: "check_circle" },
  unselected: { ios: "circle", android: "radio_button_unchecked" },
} satisfies Record<string, SymbolViewProps["name"]>;

export type IconName = keyof typeof catalog;

export function Icon({
  name,
  color,
  size = DEFAULT_SIZE,
}: {
  name: IconName;
  color: ColorValue;
  size?: number;
}) {
  return <SymbolView name={catalog[name]} tintColor={color} size={size} resizeMode="scaleAspectFit" />;
}
