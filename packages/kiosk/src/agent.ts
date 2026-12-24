import type {
  A2uiNode,
  ActivitySummary,
  Announcement,
  Contact,
  DaemonToKiosk,
  DialEvent,
  DialLabelSet,
  DialListenState,
  FrameSettings,
  HistoryMessage,
  KioskConfig,
  PhotosResult,
  Presence,
  RingDevices,
  WeatherSummary,
} from "@kazimo/shared";
import { connectDaemon } from "./link";
import { type MicCapture, startMicCapture } from "./mic";
import { playWake, startThinking, stopThinking } from "./sounds";
import { createVoiceSession, type VoicePlayback } from "./voice";
import { voiceMeter } from "./voice-meter";

export interface AgentCallbacks {
  onAssistant: (tree: A2uiNode | null) => void;
  onWeather: (weather: WeatherSummary | null) => void;
  onPresence: (presence: Presence) => void;
  onNoisy: () => void;
  onAnswerCall: () => void;
  onActivityClear: (what: "unread" | "missed") => void;
  onPlaceCall: (roomId: string) => void;
  onSendMessage: (roomId: string, text: string) => void;
  onShowPhotos: (id: number, userId: string | null) => void;
  onHistoryRequest: (id: number, roomId: string, limit: number) => void;
  onRingStale: (userId: string, tokens: string[]) => void;
  onDial: (event: DialEvent) => void;
  onVoicePlaying: (playing: boolean) => void;
  onListen: (s: DialListenState, followup: boolean) => void;
  onConfig: (config: KioskConfig) => void;
  onLang: (lang: string) => void;
}

const startSpeech = (audio: ArrayBuffer, onFinished: () => void): VoicePlayback => {
  const url = URL.createObjectURL(new Blob([audio], { type: "audio/mpeg" }));
  const element = new Audio(url);
  const detach = voiceMeter.attach(element);
  const finish = () => {
    detach();
    URL.revokeObjectURL(url);
    onFinished();
  };
  element.onended = finish;
  element.onerror = finish;
  element.play().catch((error) => {
    console.error("speech playback failed", error);
    finish();
  });
  return {
    stop() {
      element.onended = null;
      element.onerror = null;
      element.pause();
      detach();
      URL.revokeObjectURL(url);
    },
  };
};

export interface AgentHandle {
  stop: () => void;
  sendActivity: (activity: ActivitySummary) => void;
  sendContacts: (contacts: Contact[]) => void;
  sendRingDevices: (devices: RingDevices) => void;
  sendCallPlaced: (roomId: string) => void;
  sendCallAnswered: () => void;
  sendAnnounce: (announcement: Announcement) => void;
  sendHistory: (id: number, messages: HistoryMessage[]) => void;
  sendPhotosResult: (id: number, result: PhotosResult) => void;
  sendDialLabels: (labels: DialLabelSet) => void;
  sendDialScreen: (on: boolean) => void;
  setCallActive: (active: boolean) => void;
  stopVoice: () => boolean;
  sendFault: (reason: string) => void;
  sendFrameSettings: (settings: FrameSettings) => void;
  sendBootstrapDone: () => void;
}

export function startAgent(callbacks: AgentCallbacks): AgentHandle {
  let mic: string | null = null;
  let session: Promise<MicCapture | null> | null = null;
  let lastFault: string | null = null;
  let lastActivity: ActivitySummary | null = null;
  let lastContacts: Contact[] | null = null;
  let lastRingDevices: RingDevices | null = null;
  let lastDialLabels: DialLabelSet | null = null;
  let lastDialScreen: boolean | null = null;
  let lastFrameSettings: FrameSettings | null = null;

  const voice = createVoiceSession((message) => link.send(message), startSpeech, callbacks.onVoicePlaying);

  const play = (audio: ArrayBuffer) => {
    stopThinking();
    voice.play(audio);
  };

  const startMic = () => {
    if (session) return;
    session = startMicCapture(mic, (frame) => link.sendAudio(frame)).catch((error) => {
      console.error("mic capture failed", error);
      session = null;
      return null;
    });
  };

  const link = connectDaemon((message: DaemonToKiosk) => {
    if (message.type === "config") {
      callbacks.onConfig(message.config);
      mic = message.config.mic;
      if (!message.config.enrollment) startMic();
      voice.resync();
      if (lastFault) {
        link.send({ type: "fault", reason: lastFault });
        lastFault = null;
      }
      if (lastActivity) link.send({ type: "activity", activity: lastActivity });
      if (lastContacts) link.send({ type: "contacts", contacts: lastContacts });
      if (lastRingDevices) link.send({ type: "ring-devices", devices: lastRingDevices });
      if (lastDialLabels) link.send({ type: "dial-labels", labels: lastDialLabels });
      if (lastDialScreen !== null) link.send({ type: "dial-screen", on: lastDialScreen });
      if (lastFrameSettings) link.send({ type: "frame-settings", settings: lastFrameSettings });
    } else if (message.type === "lang") callbacks.onLang(message.lang);
    else if (message.type === "assistant") callbacks.onAssistant(message.tree);
    else if (message.type === "weather") callbacks.onWeather(message.weather);
    else if (message.type === "presence") callbacks.onPresence(message.presence);
    else if (message.type === "noisy") callbacks.onNoisy();
    else if (message.type === "wake") playWake();
    else if (message.type === "thinking") (message.on ? startThinking : stopThinking)();
    else if (message.type === "listen") callbacks.onListen(message.s, message.followup);
    else if (message.type === "answer-call") callbacks.onAnswerCall();
    else if (message.type === "activity-clear") callbacks.onActivityClear(message.what);
    else if (message.type === "place-call") callbacks.onPlaceCall(message.roomId);
    else if (message.type === "send-message") callbacks.onSendMessage(message.roomId, message.text);
    else if (message.type === "show-photos") callbacks.onShowPhotos(message.id, message.userId);
    else if (message.type === "history-request")
      callbacks.onHistoryRequest(message.id, message.roomId, message.limit);
    else if (message.type === "ring-stale") callbacks.onRingStale(message.userId, message.tokens);
    else if (message.type === "dial") callbacks.onDial(message.event);
    else if (message.type === "voice-stop-ack") voice.acknowledgeStop();
  }, play);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.code !== "Space" || event.repeat) return;
    event.preventDefault();
    link.send({ type: "capture-start" });
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.code === "Space") link.send({ type: "capture-end" });
  };

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);

  return {
    stop() {
      stopThinking();
      voice.dispose();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      void session?.then((capture) => capture?.stop());
      session = null;
      link.stop();
    },
    sendActivity(activity) {
      lastActivity = activity;
      link.send({ type: "activity", activity });
    },
    sendContacts(contacts) {
      lastContacts = contacts;
      link.send({ type: "contacts", contacts });
    },
    sendRingDevices(devices) {
      lastRingDevices = devices;
      link.send({ type: "ring-devices", devices });
    },
    sendCallPlaced(roomId) {
      link.send({ type: "call-placed", roomId });
    },
    sendCallAnswered() {
      link.send({ type: "call-state", active: true, answered: true });
    },
    sendAnnounce(announcement) {
      link.send({ type: "announce", announcement });
    },
    sendHistory(id, messages) {
      link.send({ type: "history", id, messages });
    },
    sendPhotosResult(id, result) {
      link.send({ type: "photos-result", id, result });
    },
    sendDialLabels(labels) {
      lastDialLabels = labels;
      link.send({ type: "dial-labels", labels });
    },
    sendDialScreen(on) {
      lastDialScreen = on;
      link.send({ type: "dial-screen", on });
    },
    setCallActive(active) {
      voice.setCallActive(active);
    },
    stopVoice() {
      stopThinking();
      return voice.stop();
    },
    sendFault(reason) {
      lastFault = reason;
      link.send({ type: "fault", reason });
    },
    sendFrameSettings(settings) {
      lastFrameSettings = settings;
      link.send({ type: "frame-settings", settings });
    },
    sendBootstrapDone() {
      link.send({ type: "bootstrap-done" });
    },
  };
}
