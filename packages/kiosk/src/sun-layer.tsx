import type { KioskState } from "@kazimo/shared";
import { useEffect, useRef } from "react";
import { syntheticLevel } from "./envelope";
import { useKioskState } from "./state";
import {
  followSignal,
  RESTING,
  SILENT,
  type SunLevel,
  type SunTimeline,
  sunLookAt,
  sunSettled,
  sunStyle,
  sunVisible,
  veilStyle,
} from "./sun";
import { isSunFixture, sunFixture } from "./sun-fixture";
import { voiceMeter } from "./voice-meter";

const SUN_SCREENS = new Set<KioskState["kind"]>(["idle", "assistant", "message"]);

export const sunShownOver = (kind: KioskState["kind"]) => SUN_SCREENS.has(kind);

const params = new URLSearchParams(location.search);
const fixture = params.get("sun");
const frozenParam = params.get("t");
const frozenSeconds = frozenParam === null ? null : Number(frozenParam);

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const applyStyle = (element: HTMLElement, style: Record<string, string>) => {
  for (const [name, value] of Object.entries(style)) element.style.setProperty(name, value);
};

export function VoiceSun({ hidden, night }: { hidden: boolean; night: boolean }) {
  const { voice } = useKioskState();
  const ref = useRef<HTMLDivElement>(null);
  const timeline = useRef<SunTimeline>(RESTING);
  const lastLevel = useRef<SunLevel>(SILENT);
  const nightRef = useRef(night);
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    if (isSunFixture(fixture) || voice.at === 0) return;
    timeline.current = followSignal(
      timeline.current,
      voice,
      voice.at,
      lastLevel.current,
      reducedMotion.matches,
    );
    wake.current();
  }, [voice]);

  useEffect(() => {
    nightRef.current = night;
    wake.current();
  }, [night]);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const root = document.documentElement;
    const startedAt = performance.now();
    const fixed = isSunFixture(fixture);
    const frozen = fixed && frozenSeconds !== null && Number.isFinite(frozenSeconds);
    if (fixed)
      timeline.current = sunFixture(fixture, startedAt, frozen ? frozenSeconds : null, reducedMotion.matches);
    let frame = 0;
    let running = false;

    const levelAt = (now: number): SunLevel => {
      if (timeline.current.phase !== "speaking") return SILENT;
      if (fixed) return syntheticLevel((now - timeline.current.since) / 1000);
      return voiceMeter.level(now);
    };

    const draw = (now: number) => {
      const clock = frozen ? startedAt : now;
      const level = levelAt(clock);
      lastLevel.current = level;
      const look = sunLookAt(timeline.current, clock, level, reducedMotion.matches);
      applyStyle(element, sunStyle(look, nightRef.current));
      applyStyle(root, veilStyle(look));
      element.classList.toggle("sun-up", sunVisible(look));
      if (frozen || sunSettled(timeline.current, clock)) {
        running = false;
        return;
      }
      frame = requestAnimationFrame(draw);
    };

    const start = () => {
      if (running) return;
      running = true;
      frame = requestAnimationFrame(draw);
    };

    wake.current = start;
    start();
    return () => {
      cancelAnimationFrame(frame);
      running = false;
      wake.current = () => {};
    };
  }, []);

  return (
    <div ref={ref} className={hidden ? "sun sun-away" : "sun"} aria-hidden="true">
      <div className="sun-sink">
        <div className="sun-body">
          <div className="sun-halo" />
          <div className="sun-disc" />
        </div>
      </div>
    </div>
  );
}
