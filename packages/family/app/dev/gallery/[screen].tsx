import { Redirect, useLocalSearchParams } from "expo-router";
import type { ComponentType } from "react";

const Screen: ComponentType<{ id: string }> | null = __DEV__
  ? require("../../../src/dev/gallery").GalleryScreen
  : null;

export default function GalleryScreenRoute() {
  const { screen } = useLocalSearchParams<{ screen: string }>();
  return Screen ? <Screen id={screen ?? ""} /> : <Redirect href="/" />;
}
