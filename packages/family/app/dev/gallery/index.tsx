import { Redirect } from "expo-router";
import type { ComponentType } from "react";

const Gallery: ComponentType | null = __DEV__ ? require("../../../src/dev/gallery").GalleryIndex : null;

export default function GalleryRoute() {
  return Gallery ? <Gallery /> : <Redirect href="/" />;
}
