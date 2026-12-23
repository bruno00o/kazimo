import { appendFile, mkdir } from "node:fs/promises";
import {
  type A2uiNode,
  type Announcement,
  CAPTURE_SAMPLE_RATE,
  type DaemonToKiosk,
  type KioskToDaemon,
  type WeatherSummary,
} from "@kazimo/shared";
import { Context, Effect, Layer, Schema } from "effect";
import kioskPage from "../../kiosk/index.html";
import { Agent, type AgentReply, type ComposedScreen } from "./agent";
import { speak, transcribe, withoutLeadingWakeWord } from "./ai";
import { wavFromPcm16 } from "./audio";
import { KioskBridge, type KioskBridgeApi } from "./bridge";
import { type CaptureStore, createCaptureStore } from "./capture";
import { type DaemonConfig, daemonConfig } from "./config";
import { Dial, type DialApi } from "./dial";
import { Enrollment, type EnrollmentApi } from "./enroll";
import { FrameIdentity, type FrameIdentityApi } from "./identity";
import {
  cacheImage,
  ensureImageCacheDir,
  IMAGE_ROUTE_PREFIX,
  resolveComposerTree,
  serveCachedImage,
} from "./images";
import { kioskConfigOf } from "./kiosk-config";
import { type FrameLanguageApi, FrameLanguageService } from "./language";
import { createListener, type Listener } from "./listen";
import { Presence, type PresenceApi } from "./presence";
import { ringPlacedCall } from "./ring";
import { currentWeather, imageSearchUrl } from "./tools";
import { createVoiceTurn, type VoiceTurn } from "./turn";
import { createVoiceState, type VoiceSignal, type VoiceState } from "./voice-state";
import { defaultWakeModelPath, loadWakeModels, type WakeModels } from "./wake";

export class ServerStartError extends Schema.TaggedError<ServerStartError>()("ServerStartError", {
  cause: Schema.Defect(),
}) {}

const EC_DIST = new URL("../../kiosk/node_modules/@element-hq/element-call-embedded/dist/", import.meta.url)
  .pathname;

const CRYPTO_WASM = new URL(
  "../../kiosk/node_modules/@matrix-org/matrix-sdk-crypto-wasm/pkg/matrix_sdk_crypto_wasm_bg.wasm",
  import.meta.url,
).pathname;

const CAPTURE_PATH = `${process.env.HOME}/.kazimo/last-capture.wav`;
const A2UI_LOG_DIR = `${process.env.HOME}/.kazimo/logs`;
const A2UI_JOURNAL_PATH = `${A2UI_LOG_DIR}/a2ui.jsonl`;
const BENCH_RESULTS_PATH = `${process.env.HOME}/.kazimo/bench/latest.json`;

const log = (message: string) => console.log(`[kazimod] ${new Date().toISOString()} ${message}`);

const ANNOUNCE_MAX_CHARS = 300;
const WEATHER_REFRESH_MS = 20 * 60 * 1000;
const NOISY_DEBOUNCE_MS = 20_000;
const FAULT_REASON_MAX_CHARS = 500;

const NOISY_LINES: Record<string, string> = {
  pt: "Está muito barulho, não consigo ouvir bem.",
  fr: "Il y a trop de bruit, je n'entends pas bien.",
  es: "Hay demasiado ruido, no te oigo bien.",
  en: "It is too noisy, I cannot hear well.",
};

const noisyLine = (lang: string) =>
  NOISY_LINES[lang.split("-")[0] ?? lang] ?? "It is too noisy, I cannot hear well.";

function announcementText(lang: string, announcement: Announcement): string {
  const body = announcement.body ? announcement.body.slice(0, ANNOUNCE_MAX_CHARS) : null;
  const from = announcement.from;
  const language = lang.split("-")[0];
  if (announcement.kind === "photo") {
    const base =
      language === "pt"
        ? `${from} enviou uma foto`
        : language === "fr"
          ? `${from} a envoyé une photo`
          : language === "es"
            ? `${from} ha enviado una foto`
            : `${from} sent a photo`;
    return body ? `${base}: ${body}` : `${base}.`;
  }
  const said =
    language === "pt"
      ? "escreveu"
      : language === "fr"
        ? "a écrit"
        : language === "es"
          ? "ha escrito"
          : "wrote";
  return `${from} ${said}: ${body ?? ""}`;
}

const journal = (entry: object) =>
  appendFile(A2UI_JOURNAL_PATH, `${JSON.stringify(entry)}\n`).catch((error) =>
    log(`journal write failed: ${error}`),
  );

interface SocketData {
  id: number;
  capture: Uint8Array[] | null;
  listener: Listener | null;
  turn: VoiceTurn;
  voice: VoiceState | null;
}

interface AgentBridge {
  ask(question: string): Promise<AgentReply>;
  compose(question: string, reports: string[], speech: string): Promise<ComposedScreen>;
  conversationAlive(): boolean;
  awaitingAnswer(): boolean;
  endConversation(): void;
}

interface FrameState {
  identity: FrameIdentityApi;
  enrollment: EnrollmentApi;
  language: FrameLanguageApi;
  finishBootstrap: () => Promise<void>;
}

function start(
  config: DaemonConfig,
  agent: AgentBridge,
  wakeModels: WakeModels | null,
  bridge: KioskBridgeApi,
  dial: DialApi,
  presence: PresenceApi,
  captures: CaptureStore,
  frame: FrameState,
) {
  const isDev = process.env.NODE_ENV !== "production";
  let latestWeather: WeatherSummary | null = null;
  let sinkOwner = 0;
  let lastNoisy = 0;
  const lang = () => frame.language.current();
  const kioskConfig = () => kioskConfigOf(config, frame.identity.current(), lang(), frame.enrollment.qr());
  const pushConfig = () => bridge.send({ type: "config", config: kioskConfig() });
  frame.identity.onChange(pushConfig);
  frame.enrollment.onChange(pushConfig);
  frame.language.onChange((next) => {
    log(`frame language now ${next}`);
    agent.endConversation();
    bridge.send({ type: "lang", lang: next });
  });

  const respond = async (ws: Bun.ServerWebSocket<SocketData>, frames: Uint8Array[]) => {
    const pcm = Buffer.concat(frames);
    const seconds = pcm.byteLength / 2 / CAPTURE_SAMPLE_RATE;
    const wav = wavFromPcm16(pcm, CAPTURE_SAMPLE_RATE);
    void captures.record(wav);
    log(`capture: ${seconds.toFixed(1)}s (${pcm.byteLength} bytes)`);
    if (!config.ai.key) return;

    ws.send(JSON.stringify({ type: "thinking", on: true } as DaemonToKiosk));
    ws.data.voice?.thinking(true);
    try {
      await pipeline(ws, wav, ws.data.turn.exchange());
    } finally {
      ws.send(JSON.stringify({ type: "thinking", on: false } as DaemonToKiosk));
      ws.data.voice?.thinking(false);
    }
  };

  const showVoice = (ws: Bun.ServerWebSocket<SocketData>, signal: VoiceSignal) => {
    dial.listen(signal.s === "wait" ? { s: "wait", ms: signal.ms } : signal);
    const message: DaemonToKiosk = {
      type: "listen",
      s: signal.s,
      followup: signal.s === "wait" && signal.followup,
    };
    ws.send(JSON.stringify(message));
  };

  const scheduleVoice = (run: () => void, delayMs: number) => {
    const timer = setTimeout(run, delayMs);
    return () => clearTimeout(timer);
  };

  const sendVoice = (ws: Bun.ServerWebSocket<SocketData>, audio: Uint8Array, exchange: number) => {
    if (ws.data.turn.exchange() !== exchange) {
      log("voice dropped: stopped or interrupted while it was pending");
      return false;
    }
    ws.send(audio);
    return true;
  };

  const pipeline = async (ws: Bun.ServerWebSocket<SocketData>, wav: Uint8Array, exchange: number) => {
    const { turn } = ws.data;
    const sttStarted = Date.now();
    const text = await transcribe(config.ai, wav, lang());
    log(`transcription (${Date.now() - sttStarted}ms): ${text}`);
    if (!turn.admitTranscript(text, exchange)) return;

    const askStarted = Date.now();
    const reply = await agent.ask(withoutLeadingWakeWord(text));
    for (const report of reply.reports) log(`tool: ${report}`);
    log(`agent (${Date.now() - askStarted}ms): ${reply.speech}`);
    if (!reply.speech.trim() || turn.exchange() !== exchange) return;

    const sendTree = (tree: A2uiNode | null) => {
      if (turn.exchange() !== exchange) return;
      const message: DaemonToKiosk = { type: "assistant", tree };
      ws.send(JSON.stringify(message));
    };

    const composeStarted = Date.now();
    const composed = reply.screenClaimed
      ? journal({
          ts: new Date().toISOString(),
          question: text,
          reports: reply.reports,
          speech: reply.speech,
          tree: null,
          claimed: true,
        }).then(() => sendTree(null))
      : agent
          .compose(text, reply.reports, reply.speech)
          .then(async (screen) => {
            const outcome = screen.tree ? "tree" : (screen.error ?? "null");
            log(`composer (${Date.now() - composeStarted}ms): ${outcome}`);
            const tree = screen.tree
              ? await resolveComposerTree(
                  screen.tree,
                  (query) => imageSearchUrl(config.agent, query),
                  cacheImage,
                )
              : null;
            if (screen.tree && !tree) log("composer tree dropped: images unresolved");
            await journal({
              ts: new Date().toISOString(),
              question: text,
              reports: reply.reports,
              speech: reply.speech,
              tree,
              error: screen.error,
            });
            sendTree(tree);
          })
          .catch((error) => log(`composer failed: ${error}`));

    const ttsStarted = Date.now();
    const audio = await speak(config.ai, reply.speech, lang());
    if (audio) {
      log(`tts (${Date.now() - ttsStarted}ms): ${audio.byteLength} bytes`);
      if (sendVoice(ws, audio, exchange)) turn.settleNextVoice(reply.final);
    } else {
      log(`tts skipped: no reference file and no catalog voice for "${lang()}"`);
    }
    await composed;
  };

  const announceNoisy = async (ws: Bun.ServerWebSocket<SocketData>) => {
    ws.send(JSON.stringify({ type: "noisy" } as DaemonToKiosk));
    if (!config.ai.key) return;
    const exchange = ws.data.turn.exchange();
    const audio = await speak(config.ai, noisyLine(lang()), lang());
    if (audio) sendVoice(ws, audio, exchange);
  };

  const handleUtterance = (
    ws: Bun.ServerWebSocket<SocketData>,
    frames: Uint8Array[],
    level: number,
    isFollowup: boolean,
  ) => {
    log(`capture level ${Math.round(level)}${isFollowup ? " (follow-up)" : ""}`);
    if (level >= config.wake.captureRmsMin) {
      void respond(ws, frames).catch((error) => log(`agent pipeline failed: ${error}`));
      return;
    }
    if (isFollowup) {
      log("follow-up dropped: below near-speech level");
      return;
    }
    const now = Date.now();
    if (now - lastNoisy < NOISY_DEBOUNCE_MS) return;
    lastNoisy = now;
    log("too noisy: wake capture below near-speech level");
    void announceNoisy(ws).catch((error) => log(`noisy feedback failed: ${error}`));
  };

  const socketData = (): SocketData => {
    const data: SocketData = {
      id: Date.now(),
      capture: null,
      listener: null,
      voice: null,
      turn: createVoiceTurn({
        listener: () => data.listener,
        conversationAlive: agent.conversationAlive,
        awaitingAnswer: agent.awaitingAnswer,
        endConversation: agent.endConversation,
        log,
      }),
    };
    return data;
  };

  const server = Bun.serve<SocketData>({
    hostname: config.host,
    port: config.port,
    development: isDev && { hmr: true, console: true },

    routes: {
      "/": kioskPage,

      "/api/config": () => Response.json(kioskConfig()),

      ...(isDev && {
        "/api/bench": async () => {
          const results = Bun.file(BENCH_RESULTS_PATH);
          if (!(await results.exists())) return new Response("no bench results", { status: 404 });
          return new Response(results, { headers: { "content-type": "application/json" } });
        },
      }),
    },

    async fetch(req, srv) {
      const p = new URL(req.url).pathname;

      if (p === "/ws" && srv.upgrade(req, { data: socketData() })) return;

      if (p.startsWith(IMAGE_ROUTE_PREFIX)) {
        return (await serveCachedImage(p)) ?? new Response("not found", { status: 404 });
      }

      if (p.endsWith("matrix_sdk_crypto_wasm_bg.wasm")) {
        return new Response(Bun.file(CRYPTO_WASM), {
          headers: { "content-type": "application/wasm" },
        });
      }

      if (p.startsWith("/call/")) {
        const f = Bun.file(`${EC_DIST}${p.slice("/call/".length) || "index.html"}`);
        return (await f.exists()) ? new Response(f) : new Response(Bun.file(`${EC_DIST}index.html`));
      }

      return new Response("not found", { status: 404 });
    },

    websocket: {
      open(ws) {
        log(`kiosk connected (${ws.data.id})`);
        sinkOwner = ws.data.id;
        bridge.setSink((message) => ws.send(JSON.stringify(message)));
        ws.data.voice = createVoiceState((signal) => showVoice(ws, signal), scheduleVoice);
        if (wakeModels) {
          ws.data.listener = createListener(
            wakeModels,
            config.wake.threshold,
            {
              onWake() {
                log("wake word detected");
                ws.data.turn.woke();
                const wake: DaemonToKiosk = { type: "wake" };
                ws.send(JSON.stringify(wake));
              },
              onRearm() {
                log("listening again: nothing to answer was heard");
                const wake: DaemonToKiosk = { type: "wake" };
                ws.send(JSON.stringify(wake));
              },
              onUtterance(frames, meta) {
                handleUtterance(ws, frames, meta.level, meta.followup);
              },
              onScore(score, rms) {
                log(`wake score ${score.toFixed(2)} rms ${Math.round(rms)}`);
              },
              onWindowOpen(waitMs, followup) {
                ws.data.voice?.windowOpened(waitMs, followup);
              },
              onSpeech() {
                ws.data.voice?.speechHeard();
              },
              onWindowClose() {
                ws.data.voice?.windowClosed();
              },
            },
            config.followupWindowMs,
          );
        }
        const hello: DaemonToKiosk = { type: "config", config: kioskConfig() };
        ws.send(JSON.stringify(hello));
        ws.subscribe("weather");
        ws.subscribe("presence");
        ws.send(JSON.stringify({ type: "presence", presence: presence.current() } as DaemonToKiosk));
        if (latestWeather)
          ws.send(JSON.stringify({ type: "weather", weather: latestWeather } as DaemonToKiosk));
      },
      message(ws, raw) {
        if (typeof raw !== "string") {
          const frame = new Uint8Array(raw);
          if (ws.data.listener) ws.data.listener.push(frame);
          else ws.data.capture?.push(frame);
          return;
        }
        const msg = JSON.parse(raw) as KioskToDaemon;
        if (msg.type === "ready") log("kiosk reports ready");
        else if (msg.type === "event") log(`kiosk event: ${msg.name}`);
        else if (msg.type === "activity") {
          bridge.setActivity(msg.activity);
          ws.data.turn.ringingChanged(msg.activity.ringing !== null);
          log(
            `activity: ${msg.activity.unread.length} unread, ${msg.activity.missed.length} missed` +
              (msg.activity.ringing ? `, ringing from ${msg.activity.ringing.from}` : ""),
          );
        } else if (msg.type === "contacts") {
          bridge.setContacts(msg.contacts);
          log(`contacts: ${msg.contacts.map((contact) => contact.displayName).join(", ") || "none"}`);
        } else if (msg.type === "ring-devices") {
          bridge.setRingDevices(msg.devices);
          const entries = Object.entries(msg.devices);
          const counted = entries.map(([userId, tokens]) => `${userId} (${tokens.length})`).join(", ");
          log(`ring devices: ${counted || "none"}`);
        } else if (msg.type === "dial-labels") {
          dial.setLabels(msg.labels);
        } else if (msg.type === "dial-screen") {
          dial.setScreen(msg.on);
        } else if (msg.type === "frame-settings") {
          if (!frame.language.request(msg.settings.lang) && frame.language.pinned && msg.settings.lang)
            log(`frame language ${msg.settings.lang} ignored: KAZIMO_LANG pins ${lang()}`);
        } else if (msg.type === "bootstrap-done") {
          void frame
            .finishBootstrap()
            .then(() => log("control room ready, bootstrap admin invited"))
            .catch((error) => log(`bootstrap finish failed: ${error}`));
        } else if (msg.type === "history" || msg.type === "photos-result") {
          bridge.resolveRequest(msg);
        } else if (msg.type === "announce") {
          if (config.ai.key) {
            const text = announcementText(lang(), msg.announcement);
            const exchange = ws.data.turn.exchange();
            void speak(config.ai, text, lang())
              .then((audio) => {
                if (audio) sendVoice(ws, audio, exchange);
              })
              .catch((error) => log(`announce failed: ${error}`));
          }
        } else if (msg.type === "playback-start") {
          ws.data.voice?.voice(true);
          ws.data.turn.voiceStarted();
        } else if (msg.type === "playback-end") {
          ws.data.voice?.voice(false);
          ws.data.turn.voiceEnded();
        } else if (msg.type === "voice-stopped") {
          ws.data.voice?.voice(false);
          ws.data.turn.voiceStopped();
          ws.send(JSON.stringify({ type: "voice-stop-ack" } as DaemonToKiosk));
        } else if (msg.type === "call-state") {
          if (msg.active) ws.data.voice?.reset();
          ws.data.turn.callChanged(msg.active);
        } else if (msg.type === "call-placed") {
          void ringPlacedCall(config.ring, bridge, msg.roomId, crypto.randomUUID());
        } else if (msg.type === "fault") log(`kiosk fault: ${msg.reason.slice(0, FAULT_REASON_MAX_CHARS)}`);
        else if (msg.type === "capture-start") {
          if (ws.data.listener) ws.data.listener.forceStart();
          else ws.data.capture = [];
        } else if (msg.type === "capture-end") {
          if (ws.data.listener) ws.data.listener.forceEnd();
          else if (ws.data.capture) {
            const frames = ws.data.capture;
            ws.data.capture = null;
            void respond(ws, frames).catch((error) => log(`agent pipeline failed: ${error}`));
          }
        }
      },
      close(ws) {
        log(`kiosk disconnected (${ws.data.id})`);
        ws.data.voice?.dispose();
        if (sinkOwner === ws.data.id) bridge.setSink(null);
      },
    },
  });

  dial.onEvent((event) => {
    if (event.t === "pong" || event.t === "hello") return;
    bridge.send({ type: "dial", event });
  });

  presence.onChange((next) => {
    server.publish("presence", JSON.stringify({ type: "presence", presence: next } as DaemonToKiosk));
  });

  const refreshWeather = async () => {
    const weather = await currentWeather(config.agent);
    if (!weather) return;
    latestWeather = weather;
    server.publish("weather", JSON.stringify({ type: "weather", weather } as DaemonToKiosk));
  };
  void refreshWeather();
  setInterval(() => void refreshWeather(), WEATHER_REFRESH_MS);

  return server;
}

export class KioskServer extends Context.Service<
  KioskServer,
  {
    readonly server: Bun.Server<SocketData>;
  }
>()("kazimo/kazimod/KioskServer") {
  static readonly layer = Layer.effect(
    KioskServer,
    Effect.gen(function* () {
      const config = yield* daemonConfig;
      const agent = yield* Agent;
      const kioskBridge = yield* KioskBridge;
      const dial = yield* Dial;
      const presence = yield* Presence;
      const identity = yield* FrameIdentity;
      const enrollment = yield* Enrollment;
      const language = yield* FrameLanguageService;
      const frame: FrameState = {
        identity,
        enrollment,
        language,
        finishBootstrap: () => Effect.runPromise(identity.finishBootstrap()),
      };
      const bridge: AgentBridge = {
        ask: (question) => Effect.runPromise(agent.ask(question)),
        compose: (question, reports, speech) => Effect.runPromise(agent.compose(question, reports, speech)),
        conversationAlive: () => Effect.runSync(agent.conversationAlive()),
        awaitingAnswer: () => Effect.runSync(agent.awaitingAnswer()),
        endConversation: () => Effect.runSync(agent.endConversation()),
      };

      yield* Effect.promise(() => mkdir(A2UI_LOG_DIR, { recursive: true }));
      yield* Effect.promise(() => ensureImageCacheDir());

      const captures = createCaptureStore(config.debugCapture, CAPTURE_PATH, log);
      yield* Effect.promise(() => captures.prepare());

      const wakeModelPath = config.wake.modelPath ?? defaultWakeModelPath;
      const wakeModels = yield* Effect.tryPromise(() => loadWakeModels(wakeModelPath)).pipe(
        Effect.tap(() => Effect.log(`wake word listening with ${wakeModelPath}`)),
        Effect.catch((error) =>
          Effect.log(`wake word disabled, push-to-talk only: ${error.cause}`).pipe(Effect.as(null)),
        ),
      );

      const server = yield* Effect.acquireRelease(
        Effect.try({
          try: () => start(config, bridge, wakeModels, kioskBridge, dial, presence, captures, frame),
          catch: (cause) => new ServerStartError({ cause }),
        }),
        (running) => Effect.promise(() => running.stop(true)),
      );

      yield* Effect.log(`serving kiosk on http://localhost:${server.port}`);
      yield* Effect.log(
        config.ring
          ? "ring gateway on, device tokens published by the family app" +
              ` (env override for ${Object.keys(config.ring.deviceTokens).length} contacts)`
          : "ring gateway off",
      );

      return KioskServer.of({ server });
    }),
  );
}
