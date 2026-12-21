import { tokens } from "@kazimo/shared";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { type Box, sunSinkFor } from "./sun";

const ROOM_GAP_VH = 2;
const SUN_SIZE_VH = Number.parseFloat(tokens.size.voiceSun);

let owner: object | null = null;

const setSink = (sink: number) => document.documentElement.style.setProperty("--sun-sink", sink.toFixed(4));

const boxesIn = (root: HTMLElement): Box[] => {
  const boxes: Box[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) boxes.push(rect);
  }
  for (const element of root.querySelectorAll("svg, figure img")) boxes.push(element.getBoundingClientRect());
  return boxes;
};

export const measureSunRoom = (root: HTMLElement) => {
  const unit = innerHeight / 100;
  return sunSinkFor(boxesIn(root), innerWidth, innerHeight, SUN_SIZE_VH * unit, ROOM_GAP_VH * unit);
};

export function useSunRoom(ref: RefObject<HTMLElement | null>, settled: () => boolean) {
  const token = useRef({});

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !settled()) return;
    owner = token.current;
    setSink(measureSunRoom(root));
  });

  useEffect(
    () => () => {
      if (owner !== token.current) return;
      owner = null;
      setSink(0);
    },
    [],
  );
}
