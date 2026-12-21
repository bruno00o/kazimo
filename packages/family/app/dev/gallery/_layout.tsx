import { Stack } from "expo-router";
import { modalPresentation, sheetPresentation, useHeaderOptions } from "../../../src/header";

export const unstable_settings = { anchor: "index" };

export default function GalleryLayout() {
  const headerOptions = useHeaderOptions();
  return (
    <Stack screenOptions={headerOptions}>
      <Stack.Screen name="index" />
      <Stack.Screen name="[screen]" options={{ animation: "none" }} />
      <Stack.Screen name="sheet/[screen]" options={sheetPresentation} />
      <Stack.Screen name="modal/[screen]" options={modalPresentation} />
    </Stack>
  );
}
