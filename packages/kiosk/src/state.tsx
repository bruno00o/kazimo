import type { DialListenState, KioskConfig, KioskState, Presence, WeatherSummary } from "@kazimo/shared";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { type AgentHandle, startAgent } from "./agent";
import { enrollmentFlipped } from "./enrollment";
import { startKiosk } from "./matrix/controller";

const NOISY_HINT_MS = 4000;

export interface VoiceSignal {
  readonly s: DialListenState;
  readonly followup: boolean;
  readonly at: number;
}

const QUIET: VoiceSignal = { s: "off", followup: false, at: 0 };

const params = new URLSearchParams(location.search);
const forcedState = params.get("state");
const forcedLang = params.get("lang");
const forcedNight = params.get("night") === "1";

const StateCtx = createContext<{
  state: KioskState;
  setState: (s: KioskState) => void;
  lang: string;
  night: boolean;
  presence: Presence;
  weather: WeatherSummary | null;
  noisy: boolean;
  config: KioskConfig | null;
  paired: boolean | null;
  voice: VoiceSignal;
}>({
  state: { kind: "idle", photo: null },
  setState: () => {},
  lang: "en",
  night: false,
  presence: "unknown",
  weather: null,
  noisy: false,
  config: null,
  paired: null,
  voice: QUIET,
});

export function KioskStateProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<KioskState>({ kind: "idle", photo: null });
  const [lang, setLang] = useState(forcedLang ?? "en");
  const [night, setNight] = useState(forcedNight);
  const [presence, setPresence] = useState<Presence>("unknown");
  const [weather, setWeather] = useState<WeatherSummary | null>(null);
  const [noisy, setNoisy] = useState(false);
  const [config, setConfig] = useState<KioskConfig | null>(null);
  const [paired, setPaired] = useState<boolean | null>(null);
  const [voice, setVoice] = useState<VoiceSignal>(QUIET);
  const noisyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showNoisy = useCallback(() => {
    setNoisy(true);
    if (noisyTimer.current) clearTimeout(noisyTimer.current);
    noisyTimer.current = setTimeout(() => setNoisy(false), NOISY_HINT_MS);
  }, []);

  const bootConfig = useRef<KioskConfig | null>(null);

  const adoptConfig = useCallback((next: KioskConfig) => {
    if (enrollmentFlipped(bootConfig.current, next)) {
      location.reload();
      return;
    }
    bootConfig.current ??= next;
    setConfig(next);
    if (!forcedLang) setLang(next.lang);
  }, []);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json() as Promise<KioskConfig>)
      .then(adoptConfig)
      .catch(() => {});
  }, [adoptConfig]);

  const showListen = useCallback((s: DialListenState, followup: boolean) => {
    setVoice({ s, followup, at: performance.now() });
  }, []);

  useEffect(() => {
    if (forcedState) {
      const agent: AgentHandle = startAgent({
        onAssistant: (tree) => setState(tree ? { kind: "assistant", tree } : { kind: "idle", photo: null }),
        onWeather: setWeather,
        onPresence: () => {},
        onNoisy: showNoisy,
        onAnswerCall: () => {},
        onActivityClear: () => {},
        onPlaceCall: () => {},
        onSendMessage: () => {},
        onShowPhotos: (id) => agent.sendPhotosResult(id, { shown: 0, from: null, timestamp: null }),
        onHistoryRequest: (id) => agent.sendHistory(id, []),
        onRingStale: () => {},
        onDial: () => {},
        onVoicePlaying: () => {},
        onListen: showListen,
        onConfig: () => {},
        onLang: () => {},
      });
      return agent.stop;
    }

    let agent: AgentHandle | null = null;
    const handle = startKiosk({
      setState: (next) => {
        agent?.setCallActive(next.kind === "in-call");
        setState(next);
      },
      setLang: forcedLang ? () => {} : setLang,
      setNight: forcedNight ? () => {} : setNight,
      reportActivity: (activity) => agent?.sendActivity(activity),
      reportContacts: (contacts) => agent?.sendContacts(contacts),
      reportRingDevices: (devices) => agent?.sendRingDevices(devices),
      reportCallPlaced: (roomId) => agent?.sendCallPlaced(roomId),
      reportCallAnswered: () => agent?.sendCallAnswered(),
      reportPaired: setPaired,
      reportDialLabels: (labels) => agent?.sendDialLabels(labels),
      reportDialScreen: (on) => agent?.sendDialScreen(on),
      announce: (announcement) => agent?.sendAnnounce(announcement),
      stopVoice: () => void agent?.stopVoice(),
      reportFault: (reason) => agent?.sendFault(reason),
      reportSettings: (settings) => agent?.sendFrameSettings(settings),
      finishBootstrap: () => agent?.sendBootstrapDone(),
    });
    agent = startAgent({
      onAssistant: handle.showAssistant,
      onWeather: setWeather,
      onPresence: (next) => {
        handle.setPresence(next);
        setPresence(next);
      },
      onNoisy: showNoisy,
      onAnswerCall: handle.answerCall,
      onActivityClear: handle.clearActivity,
      onPlaceCall: handle.placeCall,
      onSendMessage: handle.sendMessage,
      onShowPhotos: (id, userId) => {
        void handle.showPhotos(userId).then((result) => agent?.sendPhotosResult(id, result));
      },
      onHistoryRequest: (id, roomId, limit) => {
        void handle.history(roomId, limit).then((messages) => agent?.sendHistory(id, messages));
      },
      onRingStale: handle.dropRingTokens,
      onDial: handle.dialEvent,
      onVoicePlaying: handle.setVoicePlaying,
      onListen: showListen,
      onConfig: adoptConfig,
      onLang: (next) => {
        handle.setLang(next);
        if (!forcedLang) setLang(next);
      },
    });
    return () => {
      agent?.stop();
      handle.stop();
    };
  }, [showNoisy, showListen, adoptConfig]);

  return (
    <StateCtx.Provider
      value={{ state, setState, lang, night, presence, weather, noisy, config, paired, voice }}
    >
      {children}
    </StateCtx.Provider>
  );
}

export const useKioskState = () => useContext(StateCtx);
