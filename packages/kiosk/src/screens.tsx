import type { A2uiNode, ActivitySummary, KioskState, Person, PhotoRef, WeatherSummary } from "@kazimo/shared";
import { formatPairingCode, pairingQrPayload, tokens } from "@kazimo/shared";
import { MessageSquare, Phone } from "lucide-react";
import { toString as qrToString } from "qrcode";
import { useEffect, useState } from "react";
import { A2uiView, ICONS } from "./a2ui";
import { type BadgeGroup, badgeFor } from "./activity";
import { faceMarkers } from "./faces";
import { stringsFor } from "./i18n";
import { screenThemeClass } from "./night";
import { useKioskState } from "./state";

function useScreenClass() {
  const { night } = useKioskState();
  return `screen ${screenThemeClass(night)}`;
}

function Aurora({ periodMs, color }: { periodMs: number; color?: string }) {
  const style = {
    "--aurora-period": `${periodMs}ms`,
    ...(color && { "--aurora-color": color }),
  } as React.CSSProperties;
  return <div className="aurora" style={style} />;
}

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const timeLabel = (now: Date, locale: string) =>
  now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });

function Clock({ locale }: { locale: string }) {
  const now = useNow();
  return (
    <>
      <div className="clock">{timeLabel(now, locale)}</div>
      <div className="date">
        {now.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" })}
      </div>
    </>
  );
}

function AmbientPills({
  locale,
  weather,
  showTime,
}: {
  locale: string;
  weather: WeatherSummary | null;
  showTime: boolean;
}) {
  const now = useNow();
  if (!weather && !showTime) return null;
  const WeatherIcon = weather ? ICONS[weather.icon] : null;
  return (
    <div className="ambient-pills">
      {showTime && (
        <div className="activity-pill">
          <span>{timeLabel(now, locale)}</span>
        </div>
      )}
      {weather && WeatherIcon && (
        <div className="activity-pill">
          <WeatherIcon strokeWidth={2.25} />
          <span>{weather.tempC}°</span>
        </div>
      )}
    </div>
  );
}

function Avatar({ person, size }: { person: Person; size: string }) {
  if (person.avatarUrl) {
    return <img className="avatar" src={person.avatarUrl} alt="" style={{ width: size, height: size }} />;
  }
  return (
    <div className="avatar-fallback" style={{ width: size, height: size, fontSize: `calc(${size} / 2.3)` }}>
      {person.displayName.charAt(0).toUpperCase()}
    </div>
  );
}

const MAX_BADGE_NAMES = 2;

const groupNames = (groups: BadgeGroup[], others: string) => {
  const shown = groups
    .slice(0, MAX_BADGE_NAMES)
    .map((group) => group.name)
    .join(", ");
  return groups.length > MAX_BADGE_NAMES ? `${shown} ${others}` : shown;
};

function ActivityBadges({
  activity,
  hint,
  others,
}: {
  activity?: ActivitySummary;
  hint: string;
  others: string;
}) {
  const badge = badgeFor(activity);
  if (!badge) return null;
  return (
    <div className="activity-badges">
      <div className="activity-pills">
        {badge.missed.length > 0 && (
          <div className="activity-pill">
            <Phone fill="currentColor" />
            <span>{groupNames(badge.missed, others)}</span>
          </div>
        )}
        {badge.unread.length > 0 && (
          <div className="activity-pill">
            <MessageSquare fill="currentColor" />
            <span>{groupNames(badge.unread, others)}</span>
          </div>
        )}
      </div>
      <div className="activity-hint">{hint}</div>
    </div>
  );
}

export function IdleScreen({
  photo,
  locale,
  activity,
  badgeHint,
  badgeOthers,
  weather,
}: {
  photo: PhotoRef | null;
  locale: string;
  activity?: ActivitySummary;
  badgeHint: string;
  badgeOthers: string;
  weather: WeatherSummary | null;
}) {
  if (photo) {
    return (
      <div className="screen theme-dark">
        <img className="photo-backdrop" src={photo.url} alt="" />
        <img className="photo-full" src={photo.url} alt="" />
        {photo.caption && (
          <>
            <div className="photo-scrim" />
            <div className="photo-caption">{photo.caption}</div>
          </>
        )}
        <ActivityBadges activity={activity} hint={badgeHint} others={badgeOthers} />
        <AmbientPills locale={locale} weather={weather} showTime />
      </div>
    );
  }
  return (
    <div className="screen theme-dark">
      <Aurora periodMs={tokens.breath.idleMs} />
      <Clock locale={locale} />
      <ActivityBadges activity={activity} hint={badgeHint} others={badgeOthers} />
      <AmbientPills locale={locale} weather={weather} showTime={false} />
    </div>
  );
}

export function IncomingCallScreen({ caller, verb }: { caller: Person; verb: string }) {
  const screenClass = useScreenClass();
  return (
    <div className={screenClass}>
      <Aurora periodMs={tokens.breath.callMs} />
      <div className="rings" style={{ width: "34vh", height: "34vh" }}>
        <div className="ring" />
        <div className="ring" />
        <Avatar person={caller} size="34vh" />
      </div>
      <div className="name">{caller.displayName}</div>
      <div className="soft">{verb}</div>
    </div>
  );
}

export function InCallScreen({ children }: { children?: React.ReactNode }) {
  return (
    <div id="call-container" style={{ position: "fixed", inset: 0, background: tokens.theme.dark.ground }}>
      {children}
    </div>
  );
}

const FACE_SIZE = "46vh";
const NEIGHBOUR_SIZE = "24vh";

function FaceNeighbour({ person, side }: { person: Person | undefined; side: "previous" | "next" }) {
  if (!person) return null;
  return (
    <div className={`face-neighbour face-neighbour-${side}`}>
      <Avatar person={person} size={NEIGHBOUR_SIZE} />
    </div>
  );
}

export function FacesScreen({
  people,
  focused,
  activity,
}: {
  people: Person[];
  focused: number;
  activity?: ActivitySummary;
}) {
  const screenClass = useScreenClass();
  const person = people[focused];
  if (!person) return null;
  const markers = faceMarkers(activity, person.userId);
  return (
    <div className={screenClass}>
      <Aurora periodMs={tokens.breath.idleMs} />
      <FaceNeighbour person={people[focused - 1]} side="previous" />
      <FaceNeighbour person={people[focused + 1]} side="next" />
      <div key={person.userId} className="face">
        <div className="face-portrait">
          <Avatar person={person} size={FACE_SIZE} />
          {(markers.missed || markers.unread) && (
            <div className="face-markers">
              {markers.missed && (
                <span className="face-marker">
                  <Phone fill="currentColor" />
                </span>
              )}
              {markers.unread && (
                <span className="face-marker">
                  <MessageSquare fill="currentColor" />
                </span>
              )}
            </div>
          )}
        </div>
        <div className="name">{person.displayName}</div>
      </div>
    </div>
  );
}

export function MessageScreen({ from, text, photo }: { from: Person; text?: string; photo?: PhotoRef }) {
  const screenClass = useScreenClass();
  return (
    <div className={screenClass}>
      <Aurora periodMs={tokens.breath.idleMs} />
      {photo && <img className="message-photo" src={photo.url} alt="" />}
      <div className="sender">{from.displayName}</div>
      {text && <div className="message-text">{text}</div>}
      {photo?.caption && <div className="caption">{photo.caption}</div>}
    </div>
  );
}

export function AssistantScreen({ tree }: { tree: A2uiNode }) {
  const screenClass = useScreenClass();
  return (
    <div className={screenClass}>
      <A2uiView tree={tree} />
    </div>
  );
}

export function DegradedScreen({ title }: { title: string }) {
  const screenClass = useScreenClass();
  return (
    <div className={screenClass}>
      <Aurora periodMs={tokens.breath.idleMs} color="rgba(95, 99, 104, 0.14)" />
      <div className="degraded-title">{title}</div>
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
      color: { dark: tokens.theme.light.ink, light: tokens.theme.light.ground },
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

export function PairingScreen({ userId, code }: { userId: string; code: string }) {
  const { lang } = useKioskState();
  const strings = stringsFor(lang);
  const source = usePairingQr(userId, code);
  const screenClass = useScreenClass();
  return (
    <div className={screenClass}>
      <Aurora periodMs={tokens.breath.idleMs} />
      {source && <img className="pairing-qr" src={source} alt="" />}
      <div className="pairing-code">{formatPairingCode(code)}</div>
      <div className="soft">{strings.pairingPrompt}</div>
    </div>
  );
}

export function ScreenFor({ state }: { state: KioskState }) {
  const { lang, weather } = useKioskState();
  const strings = stringsFor(lang);

  switch (state.kind) {
    case "idle":
      return (
        <IdleScreen
          photo={state.photo}
          locale={strings.locale}
          activity={state.activity}
          badgeHint={strings.badgeHint}
          badgeOthers={strings.badgeOthers}
          weather={weather}
        />
      );
    case "incoming-call":
      return <IncomingCallScreen caller={state.caller} verb={strings.incomingCall} />;
    case "in-call":
      return <InCallScreen />;
    case "message":
      return <MessageScreen from={state.from} text={state.text} photo={state.photo} />;
    case "assistant":
      return <AssistantScreen tree={state.tree} />;
    case "faces":
      return <FacesScreen people={state.people} focused={state.focused} activity={state.activity} />;
    case "degraded":
      return <DegradedScreen title={strings.degradedTitle} />;
    default:
      return (
        <IdleScreen
          photo={null}
          locale={strings.locale}
          badgeHint={strings.badgeHint}
          badgeOthers={strings.badgeOthers}
          weather={weather}
        />
      );
  }
}
