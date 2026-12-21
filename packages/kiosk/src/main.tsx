import type { A2uiNode, ActivitySummary, KioskState, Person, PersonTint, PhotoRef } from "@kazimo/shared";
import { ENROLL_SECRET_BYTES, enrollQrPayload, pairingQrPayload, tokens } from "@kazimo/shared";
import { EarOff } from "lucide-react";
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { focusAfter } from "./faces";
import { screenAsleep } from "./presence";
import { AssistantScreen, PairingScreen, ScreenFor } from "./screens";
import { KioskStateProvider, useKioskState } from "./state";
import { sunShownOver, VoiceSun } from "./sun-layer";

function cssVars(obj: object, prefix: string): [string, string][] {
  return Object.entries(obj).flatMap(([key, value]) =>
    typeof value === "object" ? cssVars(value, `${prefix}-${key}`) : [[`${prefix}-${key}`, String(value)]],
  );
}

for (const [name, value] of cssVars(tokens, "--kz")) {
  document.documentElement.style.setProperty(name, value);
}

const IDLE: KioskState = { kind: "idle", photo: null };

const ASSISTANT_FIXTURE: A2uiNode = {
  kind: "row",
  children: [
    {
      kind: "column",
      children: [
        { kind: "icon", name: "sun" },
        { kind: "number", value: "18°", label: "Today" },
        { kind: "text", text: "Sunny all day" },
      ],
    },
    { kind: "divider" },
    {
      kind: "column",
      children: [
        { kind: "icon", name: "rain" },
        { kind: "number", value: "13°", label: "Tomorrow" },
        { kind: "text", text: "Afternoon rain" },
      ],
    },
  ],
};

const RECIPE_FIXTURE: A2uiNode = {
  kind: "column",
  children: [
    { kind: "title", text: "Rice pudding" },
    {
      kind: "row",
      children: [
        {
          kind: "column",
          children: [
            { kind: "step", index: 1, text: "Cook the rice in salted water" },
            { kind: "step", index: 2, text: "Add the milk and the lemon peel" },
            { kind: "step", index: 3, text: "Stir over a low heat, 30 minutes" },
          ],
        },
        {
          kind: "column",
          children: [
            { kind: "step", index: 4, text: "Take out the peel, add the sugar" },
            { kind: "step", index: 5, text: "Off the heat, add the egg yolks" },
            { kind: "step", index: 6, text: "Dust with cinnamon" },
          ],
        },
      ],
    },
  ],
};

const fixturePerson = (displayName: string, tint: PersonTint): Person => ({
  userId: `@${displayName.toLowerCase().replace(/[^a-z]/g, "")}`,
  displayName,
  avatarUrl: null,
  tint,
});

const INES = fixturePerson("Inês", "petroleo");
const RUI = fixturePerson("Rui", "ambar");
const MARIA = fixturePerson("Maria do Carmo", "violeta");
const TIAGO = fixturePerson("Tiago", "mimosa");
const JOAO = fixturePerson("João", "tijolo");
const ANA = fixturePerson("Ana", "cortica");

const FACES_FIXTURE: Person[] = [INES, RUI, MARIA, TIAGO, JOAO, ANA];
const FACES_FIXTURE_FOCUS = 1;

const FACES_ACTIVITY: ActivitySummary = {
  unread: [
    { userId: INES.userId, from: INES.displayName, tint: INES.tint, kind: "text", body: "Olá", timestamp: 0 },
  ],
  missed: [{ userId: RUI.userId, from: RUI.displayName, timestamp: 0 }],
  ringing: null,
};

const CHIP_ACTIVITY: ActivitySummary = {
  unread: [
    { userId: INES.userId, from: INES.displayName, tint: INES.tint, kind: "text", body: "Olá", timestamp: 0 },
  ],
  missed: [],
  ringing: null,
};

const params = new URLSearchParams(location.search);
const forced = params.get("state");
const fixturePhoto: PhotoRef | null = params.get("photo")
  ? { url: params.get("photo") ?? "", caption: params.get("caption"), sender: INES.userId, timestamp: 0 }
  : null;

const FORCED: Record<string, KioskState> = {
  idle: { kind: "idle", photo: fixturePhoto, activity: CHIP_ACTIVITY },
  night: { kind: "idle", photo: fixturePhoto, activity: CHIP_ACTIVITY },
  incoming: { kind: "incoming-call", caller: MARIA },
  call: { kind: "in-call", caller: TIAGO },
  message: fixturePhoto
    ? { kind: "message", from: INES, photo: fixturePhoto }
    : { kind: "message", from: RUI, text: "I'll come round for dinner tonight." },
  degraded: { kind: "degraded" },
  faces: { kind: "faces", people: FACES_FIXTURE, focused: FACES_FIXTURE_FOCUS, activity: FACES_ACTIVITY },
  assistant: { kind: "assistant", tree: ASSISTANT_FIXTURE },
  recipe: { kind: "assistant", tree: RECIPE_FIXTURE },
};

const PAIRING_FIXTURE = { userId: "@kazimo:example.org", code: "K7M2QRVX" };

const ENROLL_FIXTURE = enrollQrPayload({
  deviceId: "KZ7M3Q9X2A",
  publicKey: new Uint8Array(32).fill(7),
  secret: new Uint8Array(ENROLL_SECRET_BYTES).fill(9),
  addresses: ["192.168.1.23:8790"],
});

const MAX_LAYERS = 3;

function FadeStack({ state, night }: { state: KioskState; night: boolean }) {
  const [layers, setLayers] = useState([{ key: 0, state }]);

  useEffect(() => {
    setLayers((prev) => {
      const last = prev[prev.length - 1];
      if (last?.state === state) return prev;
      if (last?.state.kind === "faces" && state.kind === "faces")
        return [...prev.slice(0, -1), { ...last, state }];
      return [...prev, { key: (last?.key ?? 0) + 1, state }].slice(-MAX_LAYERS);
    });
    const timer = setTimeout(() => setLayers((prev) => prev.slice(-1)), tokens.fade.inMs);
    return () => clearTimeout(timer);
  }, [state]);

  return (
    <>
      {layers.map((layer) => (
        <div key={layer.key} className="layer">
          <ScreenFor state={layer.state} night={night} />
        </div>
      ))}
    </>
  );
}

interface BenchEntry {
  question: string;
  speech: string;
  tree: A2uiNode | null;
  ms: number;
}

function GalleryScreen() {
  const [entries, setEntries] = useState<BenchEntry[] | null>(null);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    fetch("/api/bench")
      .then((r) => (r.ok ? (r.json() as Promise<BenchEntry[]>) : []))
      .then(setEntries)
      .catch(() => setEntries([]));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "ArrowRight") setIndex((i) => i + 1);
      if (event.code === "ArrowLeft") setIndex((i) => i - 1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!entries) return null;
  if (entries.length === 0) {
    return <div className="dev-note">No bench results. Run: bun packages/kazimod/bench/run.ts</div>;
  }
  const at = ((index % entries.length) + entries.length) % entries.length;
  const entry = entries[at];
  if (!entry) return null;
  return (
    <>
      {entry.tree ? (
        <AssistantScreen tree={entry.tree} night={false} />
      ) : (
        <div className="dev-note">{entry.speech || "(no tree, no speech)"}</div>
      )}
      <div className="dev-hint">{`${at + 1}/${entries.length} | ${entry.question} | ${entry.ms}ms`}</div>
    </>
  );
}

function NoisyOverlay() {
  return (
    <div className="noisy-overlay">
      <EarOff strokeWidth={2} />
    </div>
  );
}

function useFixtureFocus(enabled: boolean, count: number, initial: number) {
  const [focused, setFocused] = useState(initial);
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "ArrowRight") setFocused((at) => focusAfter(at, 1, count));
      if (event.code === "ArrowLeft") setFocused((at) => focusAfter(at, -1, count));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, count]);
  return focused;
}

const withFixtureFocus = (state: KioskState, focused: number): KioskState =>
  state.kind === "faces" ? { ...state, focused } : state;

function App() {
  const { state, night, presence, noisy, config, paired } = useKioskState();
  const fixtureFocus = useFixtureFocus(forced === "faces", FACES_FIXTURE.length, FACES_FIXTURE_FOCUS);
  const fixture = useMemo(() => withFixtureFocus(FORCED[forced ?? ""] ?? IDLE, fixtureFocus), [fixtureFocus]);
  if (forced === "gallery") return <GalleryScreen />;
  if (forced === "pairing")
    return (
      <PairingScreen
        payload={pairingQrPayload(PAIRING_FIXTURE.userId, PAIRING_FIXTURE.code)}
        code={PAIRING_FIXTURE.code}
        night={night}
      />
    );
  if (forced === "enroll") return <PairingScreen payload={ENROLL_FIXTURE} code={null} night={night} />;
  if (config?.enrollment) return <PairingScreen payload={config.enrollment.qr} code={null} night={night} />;
  if (config?.pairing && paired === false)
    return (
      <PairingScreen
        payload={pairingQrPayload(config.userId, config.pairing.code)}
        code={config.pairing.code}
        night={night}
      />
    );
  const shown = forced ? (state.kind === "assistant" ? state : fixture) : state;
  const nightShown = night || forced === "night";
  const veiled = shown.kind === "idle" && forced !== "night" && screenAsleep(night, presence);
  return (
    <>
      <FadeStack state={shown} night={nightShown} />
      <VoiceSun hidden={veiled || !sunShownOver(shown.kind)} night={nightShown} />
      {noisy && <NoisyOverlay />}
      <div className={veiled ? "night-veil veiled" : "night-veil"} />
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");

createRoot(root).render(
  <StrictMode>
    <KioskStateProvider>
      <App />
    </KioskStateProvider>
  </StrictMode>,
);
