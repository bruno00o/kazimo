import type {
  A2uiNode,
  ActivitySummary,
  KioskState,
  Person,
  PersonTint,
  PhotoRef,
  WeatherSummary,
} from "@kazimo/shared";
import { formatPairingCode, pairingQrPayload, tokens, tonesOf } from "@kazimo/shared";
import { toString as qrToString } from "qrcode";
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { A2uiView } from "./a2ui";
import { messageChipOf } from "./activity";
import { type FaceMarker, faceMarker } from "./faces";
import { type Strings, stringsFor } from "./i18n";
import { ICONS, MessageIcon, PhoneMissedIcon } from "./icons";
import { KazimoSymbol } from "./logo";
import { boundName, initialOf } from "./names";
import { screenThemeClass } from "./night";
import { useKioskState } from "./state";
import { useSunRoom } from "./sun-room";

export const tintStyle = (tint: PersonTint): CSSProperties => {
  const tones = tonesOf(tint);
  return {
    "--tint": tones.light,
    "--tint-deep": tones.deep,
    "--tint-night": tones.night,
  } as CSSProperties;
};

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const timeLabel = (now: Date, locale: string) =>
  now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

type PhotoShape = "landscape" | "portrait";

const knownShapes = new Map<string, PhotoShape>();

function usePhotoShape(url: string | null): PhotoShape | null {
  const [shape, setShape] = useState<PhotoShape | null>(() => (url ? (knownShapes.get(url) ?? null) : null));
  useEffect(() => {
    if (!url) return;
    const known = knownShapes.get(url);
    if (known) {
      setShape(known);
      return;
    }
    let live = true;
    const probe = new Image();
    probe.onload = () => {
      const measured: PhotoShape = probe.naturalHeight > probe.naturalWidth ? "portrait" : "landscape";
      knownShapes.set(url, measured);
      if (live) setShape(measured);
    };
    probe.onerror = () => {
      if (live) setShape("landscape");
    };
    probe.src = url;
    return () => {
      live = false;
    };
  }, [url]);
  return url ? shape : "landscape";
}

function PersonDisc({
  person,
  className,
  halo = true,
  marker = null,
}: {
  person: Person;
  className: string;
  halo?: boolean;
  marker?: FaceMarker | null;
}) {
  const MarkerIcon = marker === "missed" ? PhoneMissedIcon : MessageIcon;
  return (
    <div className={`disc ${className}${halo ? " disc-halo" : ""}`} style={tintStyle(person.tint)}>
      {person.avatarUrl ? (
        <img className="disc-photo" src={person.avatarUrl} alt="" />
      ) : (
        <span className="disc-initial">{initialOf(person.displayName)}</span>
      )}
      {marker && (
        <span className="disc-marker">
          <MarkerIcon />
        </span>
      )}
    </div>
  );
}

function MessageChip({ activity }: { activity?: ActivitySummary }) {
  const chip = messageChipOf(activity);
  if (!chip) return null;
  return (
    <div className="chip" style={tintStyle(chip.tint)}>
      <MessageIcon />
      <span>{chip.name}</span>
    </div>
  );
}

function Weather({ weather }: { weather: WeatherSummary | null }) {
  if (!weather) return null;
  const Icon = ICONS[weather.icon];
  return (
    <div className="weather">
      <Icon />
      <span>{weather.tempC}°</span>
    </div>
  );
}

function PhotoVeil() {
  return <div className="veil" />;
}

export function IdleScreen({
  photo,
  locale,
  activity,
  weather,
  night,
}: {
  photo: PhotoRef | null;
  locale: string;
  activity?: ActivitySummary;
  weather: WeatherSummary | null;
  night: boolean;
}) {
  const now = useNow();
  const shape = usePhotoShape(photo?.url ?? null);
  const layout = photo && !night ? shape : "landscape";
  const classes = ["screen", "idle", screenThemeClass(night), `idle-${layout ?? "pending"}`];
  return (
    <div className={classes.join(" ")}>
      {photo && (
        <div className={night ? "idle-photo idle-photo-gone" : "idle-photo"}>
          <img src={photo.url} alt="" />
          {layout === "landscape" && <PhotoVeil />}
        </div>
      )}
      <div className="sun-veil" />
      <div className="band">
        <div className="band-clock">
          <div className="clock">{timeLabel(now, locale)}</div>
          <div className="band-day">
            <div className="day">{now.toLocaleDateString(locale, { weekday: "long" })}</div>
            <div className="date">{now.toLocaleDateString(locale, { day: "numeric", month: "long" })}</div>
          </div>
        </div>
        <div className="band-side">
          <MessageChip activity={activity} />
          {!night && <Weather weather={weather} />}
        </div>
      </div>
    </div>
  );
}

function CallLayout({
  person,
  className,
  night,
  rings,
  children,
}: {
  person: Person;
  className: string;
  night: boolean;
  rings: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`screen call ${screenThemeClass(night)} ${className}`} style={tintStyle(person.tint)}>
      <div className="ring-box">
        {rings && (
          <div className="rings">
            <div className="ring ring-outer" />
            <div className="ring ring-inner" />
          </div>
        )}
        <PersonDisc person={person} className="disc-call" halo={!rings || person.avatarUrl !== null} />
      </div>
      <div className="call-text">
        <div className="name">{boundName(person.displayName)}</div>
        {children}
      </div>
    </div>
  );
}

export function IncomingCallScreen({
  caller,
  verb,
  night,
}: {
  caller: Person;
  verb: string;
  night: boolean;
}) {
  return (
    <CallLayout person={caller} className="call-incoming" night={night} rings>
      <div className="verb">{verb}</div>
    </CallLayout>
  );
}

export function InCallScreen({ caller, night }: { caller: Person; night: boolean }) {
  return (
    <CallLayout person={caller} className="call-active" night={night} rings={false}>
      <div className="wait-dots">
        <span />
        <span />
        <span />
      </div>
    </CallLayout>
  );
}

function FaceNeighbour({ person, side }: { person: Person | undefined; side: "previous" | "next" }) {
  if (!person) return null;
  return (
    <div className={`face-neighbour face-neighbour-${side}`}>
      <PersonDisc person={person} className="disc-neighbour" halo={false} />
    </div>
  );
}

export function FacesScreen({
  people,
  focused,
  activity,
  night,
}: {
  people: Person[];
  focused: number;
  activity?: ActivitySummary;
  night: boolean;
}) {
  const person = people[focused];
  if (!person) return null;
  return (
    <div className={`screen faces ${screenThemeClass(night)}`}>
      <FaceNeighbour person={people[focused - 1]} side="previous" />
      <FaceNeighbour person={people[focused + 1]} side="next" />
      <div key={person.userId} className="face">
        <PersonDisc person={person} className="disc-face" marker={faceMarker(activity, person.userId)} />
        <div className="name face-name">{boundName(person.displayName)}</div>
      </div>
    </div>
  );
}

const MESSAGE_TEXT_STEPS = ["8vh", "7.5vh", "7vh", "6.5vh", "6vh", tokens.type.floor];

const sentencesOf = (text: string): string[] => text.match(/[^.?!]+[.?!]*\s*/g) ?? [text];

function FittedText({ text, lines, className }: { text: string; lines: number; className: string }) {
  const [step, setStep] = useState(0);
  const [kept, setKept] = useState(() => sentencesOf(text).length);
  const ref = useRef<HTMLDivElement>(null);
  const sentences = sentencesOf(text);

  useLayoutEffect(() => {
    setStep(0);
    setKept(sentencesOf(text).length);
  }, [text]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || element.scrollHeight <= element.clientHeight + 1) return;
    if (step < MESSAGE_TEXT_STEPS.length - 1) setStep(step + 1);
    else if (kept > 1) setKept(kept - 1);
  });

  const style = {
    fontSize: MESSAGE_TEXT_STEPS[step],
    WebkitLineClamp: lines,
  } as CSSProperties;
  return (
    <div ref={ref} className={className} style={style}>
      {sentences.slice(0, kept).join("").trim()}
    </div>
  );
}

const TEXT_LINES_WITH_PHOTO = 2;
const TEXT_LINES_ALONE = 3;

export function MessageScreen({
  from,
  text,
  photo,
  night,
}: {
  from: Person;
  text?: string;
  photo?: PhotoRef;
  night: boolean;
}) {
  const theme = screenThemeClass(night);
  const ref = useRef<HTMLDivElement>(null);
  useSunRoom(ref, () => true);
  if (photo) {
    const words = text || photo.caption;
    return (
      <div ref={ref} className={`screen message message-photo ${theme}`}>
        <img className="message-picture" src={photo.url} alt="" />
        <PhotoVeil />
        <div className="message-foot">
          <div className="message-sender">
            <PersonDisc person={from} className="disc-sender" />
            <div className="sender">{boundName(from.displayName)}</div>
          </div>
          {words && <FittedText text={words} lines={TEXT_LINES_WITH_PHOTO} className="message-text" />}
        </div>
      </div>
    );
  }
  return (
    <div ref={ref} className={`screen message message-alone ${theme}`}>
      <div className="message-sender">
        <PersonDisc person={from} className="disc-message" />
        <div className="name">{boundName(from.displayName)}</div>
      </div>
      {text && <FittedText text={text} lines={TEXT_LINES_ALONE} className="message-text" />}
    </div>
  );
}

export function AssistantScreen({ tree, night }: { tree: A2uiNode; night: boolean }) {
  return (
    <div className={`screen assistant ${screenThemeClass(night)}`}>
      <A2uiView tree={tree} />
    </div>
  );
}

export function DegradedScreen({ title, night }: { title: string; night: boolean }) {
  return (
    <div className={`screen degraded ${screenThemeClass(night)}`}>
      <p className="degraded-title">{title}</p>
    </div>
  );
}

const QR_MARGIN_MODULES = 1;

function usePairingQr(userId: string, code: string) {
  const [source, setSource] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void qrToString(pairingQrPayload(userId, code), {
      type: "svg",
      margin: QR_MARGIN_MODULES,
      errorCorrectionLevel: "M",
      color: { dark: tokens.color.qrDark, light: tokens.color.qrLight },
    })
      .then((svg) => {
        if (live) setSource(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [userId, code]);
  return source;
}

export function PairingScreen({ userId, code, night }: { userId: string; code: string; night: boolean }) {
  const { lang } = useKioskState();
  const strings = stringsFor(lang);
  const source = usePairingQr(userId, code);
  return (
    <div className={`screen pairing ${screenThemeClass(night)}`}>
      <div className="pairing-qr">{source && <img src={source} alt="" />}</div>
      <div className="pairing-text">
        <KazimoSymbol className="pairing-symbol" />
        <div className="pairing-code">{formatPairingCode(code)}</div>
        <div className="pairing-prompt">{strings.pairingPrompt}</div>
      </div>
    </div>
  );
}

function stateScreen(state: KioskState, strings: Strings, weather: WeatherSummary | null, night: boolean) {
  switch (state.kind) {
    case "idle":
      return (
        <IdleScreen
          photo={state.photo}
          locale={strings.locale}
          activity={state.activity}
          weather={weather}
          night={night}
        />
      );
    case "incoming-call":
      return <IncomingCallScreen caller={state.caller} verb={strings.incomingCall} night={night} />;
    case "in-call":
      return <InCallScreen caller={state.caller} night={night} />;
    case "message":
      return <MessageScreen from={state.from} text={state.text} photo={state.photo} night={night} />;
    case "assistant":
      return <AssistantScreen tree={state.tree} night={night} />;
    case "faces":
      return (
        <FacesScreen people={state.people} focused={state.focused} activity={state.activity} night={night} />
      );
    case "degraded":
      return <DegradedScreen title={strings.degradedTitle} night={night} />;
  }
}

export function ScreenFor({ state, night }: { state: KioskState; night: boolean }) {
  const { lang, weather } = useKioskState();
  return stateScreen(state, stringsFor(lang), weather, night);
}
