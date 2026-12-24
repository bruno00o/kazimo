import { type PersonTint, tonesOf } from "@kazimo/shared";
import { type ReactNode, useEffect, useState } from "react";
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GRID_GAP, gridFor } from "../callLayout";
import { elapsedOf, fill } from "../format";
import { haptic } from "../haptics";
import { Icon, type IconName } from "../Icon";
import { appStrings } from "../i18n";
import { callColor, makeStyles, radius, size, space, type } from "../theme";
import { initialOf } from "../ui";

const t = appStrings();

const SECOND_MS = 1000;
const RING_SIZE = 232;
const RING_INNER_INSET = 18;
const RING_DISC_INSET = 40;
const RING_WIDTH = 4;
const RING_FAINT = 0.22;
const RING_STRONG = 0.5;
const DISC_INITIAL = 76;
const NO_ANSWER_DISC = 152;
const NO_ANSWER_BADGE = 44;
const NO_ANSWER_BADGE_INNER = 36;
const NO_ANSWER_BADGE_ICON = 18;
const QUIET_DISC = 92;
const QUIET_INITIAL = 40;
const SELF_WIDTH = 104;
const SELF_HEIGHT = 140;
const SELF_GAP = 24;
const CONTROL_ICON = 26;
const HANG_UP_ICON = 32;
const PILL_ICON = 13;
const CHIP_ICON = 12;
const SCRIM_HEIGHT = 300;
const PILL_HEIGHT = 32;
const CHIP_HEIGHT = 26;
const RINGING_NAME_SCALE = 1.15;
const CALL_MAX_SCALE = 1.6;
const CONTROL_LABEL_MAX_SCALE = 1.3;

export type CallLook = { kind: "frame" } | { kind: "person"; tint: PersonTint };

export type CallControls = {
  micOn: boolean;
  cameraOn: boolean;
  speakerOn: boolean;
  canFlip: boolean;
  onMic: () => void;
  onCamera: () => void;
  onFlip: () => void;
  onSpeaker: () => void;
};

export type CallNotice = { text: string; onSettings: () => void };

export type CallTile = {
  id: string;
  name: string;
  look: CallLook;
  video: ReactNode | null;
  speaking: boolean;
  micOn: boolean;
};

const useElapsedSeconds = (since: number | null): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since === null) return;
    const timer = setInterval(() => setNow(Date.now()), SECOND_MS);
    return () => clearInterval(timer);
  }, [since]);
  return since === null ? 0 : Math.max(0, (now - since) / SECOND_MS);
};

const discColors = (look: CallLook) =>
  look.kind === "frame"
    ? { background: callColor.disc, ink: callColor.ink }
    : { background: tonesOf(look.tint).light, ink: callColor.disc };

function CallText({
  style,
  children,
  maxScale = CALL_MAX_SCALE,
}: {
  style: object | object[];
  children: ReactNode;
  maxScale?: number;
}) {
  return (
    <Text style={style} maxFontSizeMultiplier={maxScale}>
      {children}
    </Text>
  );
}

export function CallRingingView({
  name,
  look,
  video,
  status,
  since,
  selfView,
  controls,
  notice,
  onHangUp,
}: {
  name: string;
  look: CallLook;
  video: boolean;
  status: string;
  since: number | null;
  selfView: ReactNode | null;
  controls: CallControls | null;
  notice: CallNotice | null;
  onHangUp: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const elapsed = useElapsedSeconds(since);
  const disc = discColors(look);
  return (
    <View style={styles.stage}>
      <ScrollView
        contentContainerStyle={[styles.ringingBody, { paddingTop: insets.top + space.md }]}
        bounces={false}
      >
        <View style={styles.secure} accessible>
          <Icon name="lock" color={callColor.inkSoft} size={PILL_ICON} />
          <CallText style={styles.secureText}>{video ? t.encryptedVideoCall : t.encryptedAudioCall}</CallText>
        </View>
        <View style={styles.ring} importantForAccessibility="no-hide-descendants">
          <View style={[styles.ringCircle, styles.ringOuter]} />
          <View style={[styles.ringCircle, styles.ringInner]} />
          <View style={[styles.ringDisc, { backgroundColor: disc.background }]}>
            <Text allowFontScaling={false} style={[styles.ringInitial, { color: disc.ink }]}>
              {initialOf(name)}
            </Text>
          </View>
        </View>
        <View style={styles.ringingText}>
          <CallText style={styles.ringingName} maxScale={RINGING_NAME_SCALE}>
            {name}
          </CallText>
          <CallText style={styles.ringingStatus}>{status}</CallText>
          {since !== null && <CallText style={styles.ringingTimer}>{elapsedOf(elapsed)}</CallText>}
        </View>
      </ScrollView>
      {selfView !== null && (
        <View style={[styles.self, styles.selfRinging, { bottom: insets.bottom + 236 }]}>{selfView}</View>
      )}
      <View style={[styles.controlArea, { paddingBottom: insets.bottom + space.edge }]}>
        {notice !== null && <Notice notice={notice} />}
        {controls !== null && (
          <View style={styles.labeledControls}>
            <LabeledControl
              icon={controls.micOn ? "mic" : "micOff"}
              label={t.micShort}
              accessibilityLabel={controls.micOn ? t.micOff : t.micOn}
              on={!controls.micOn}
              onPress={controls.onMic}
            />
            {video && (
              <LabeledControl
                icon={controls.cameraOn ? "camera" : "cameraOff"}
                label={t.cameraShort}
                accessibilityLabel={controls.cameraOn ? t.cameraOff : t.cameraOn}
                on={!controls.cameraOn}
                onPress={controls.onCamera}
              />
            )}
            <LabeledControl
              icon="speaker"
              label={t.speaker}
              accessibilityLabel={t.speaker}
              on={controls.speakerOn}
              onPress={controls.onSpeaker}
            />
          </View>
        )}
        <HangUp label={t.hangUp} onPress={onHangUp} />
      </View>
    </View>
  );
}

export function CallStageView({
  title,
  look,
  since,
  status,
  remote,
  group,
  selfView,
  controls,
  notice,
  onHangUp,
}: {
  title: string;
  look: CallLook;
  since: number | null;
  status: string | null;
  remote: readonly CallTile[];
  group: CallTile[] | null;
  selfView: ReactNode | null;
  controls: CallControls;
  notice: CallNotice | null;
  onHangUp: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const elapsed = useElapsedSeconds(since);
  const [main] = remote;
  const timer = since === null ? null : elapsedOf(elapsed);

  return (
    <View style={styles.stage}>
      {group === null ? (
        <View style={styles.fill}>
          {main?.video ? main.video : <QuietStage name={main?.name ?? title} look={main?.look ?? look} />}
          <View pointerEvents="none" style={styles.scrim} />
        </View>
      ) : (
        <TileGrid tiles={group} top={insets.top + space.wide + PILL_HEIGHT} bottom={insets.bottom + 190} />
      )}

      <View pointerEvents="none" style={[styles.pillRow, { top: insets.top + space.md }]}>
        <View style={[styles.pill, group !== null && styles.pillSolid]}>
          <Icon name="lock" color={callColor.ink} size={PILL_ICON} />
          <CallText style={styles.pillName} maxScale={1.3}>
            {title}
          </CallText>
          {group !== null && (
            <CallText style={styles.pillSoft} maxScale={1.3}>
              {fill(t.peopleCount, { count: group.length })}
            </CallText>
          )}
          {status !== null ? (
            <CallText style={styles.pillSoft} maxScale={1.3}>
              {status}
            </CallText>
          ) : (
            timer !== null && (
              <CallText style={[styles.pillSoft, styles.tabular]} maxScale={1.3}>
                {timer}
              </CallText>
            )
          )}
        </View>
      </View>

      {group === null && selfView !== null && (
        <View style={[styles.self, { bottom: insets.bottom + 190 + SELF_GAP }]}>{selfView}</View>
      )}

      <View
        style={[styles.controlArea, styles.controlAreaTight, { paddingBottom: insets.bottom + space.md }]}
      >
        {notice !== null && <Notice notice={notice} />}
        <View style={styles.controls}>
          <Control
            icon={controls.micOn ? "mic" : "micOff"}
            label={controls.micOn ? t.micOff : t.micOn}
            on={!controls.micOn}
            onPress={controls.onMic}
          />
          <Control
            icon={controls.cameraOn ? "camera" : "cameraOff"}
            label={controls.cameraOn ? t.cameraOff : t.cameraOn}
            on={!controls.cameraOn}
            onPress={controls.onCamera}
          />
          {controls.canFlip && (
            <Control icon="flipCamera" label={t.flipCamera} on={false} onPress={controls.onFlip} />
          )}
          <Control icon="speaker" label={t.speaker} on={controls.speakerOn} onPress={controls.onSpeaker} />
        </View>
        <HangUp label={group === null ? t.hangUp : t.leaveCall} onPress={onHangUp} />
      </View>
    </View>
  );
}

export function CallNoAnswerView({
  name,
  look,
  title = fill(t.noAnswerTitle, { name }),
  body,
  note,
  onMessage,
  onClose,
}: {
  name: string;
  look: CallLook;
  title?: string;
  body: string;
  note: string | null;
  onMessage: () => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const disc = discColors(look);
  return (
    <View
      style={[
        styles.stage,
        styles.noAnswer,
        { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.md },
      ]}
    >
      <ScrollView contentContainerStyle={styles.noAnswerBody}>
        <View style={[styles.noAnswerDisc, { backgroundColor: disc.background }]}>
          <Text allowFontScaling={false} style={[styles.ringInitial, { color: disc.ink }]}>
            {initialOf(name)}
          </Text>
          <View style={styles.noAnswerBadge}>
            <View style={styles.noAnswerBadgeInner}>
              <Icon name="hangUp" color={callColor.ink} size={NO_ANSWER_BADGE_ICON} />
            </View>
          </View>
        </View>
        <CallText style={styles.noAnswerTitle}>{title}</CallText>
        <CallText style={styles.noAnswerText}>{body}</CallText>
        {note !== null && <CallText style={styles.noAnswerNote}>{note}</CallText>}
      </ScrollView>
      <View style={styles.noAnswerActions}>
        <CallButton label={t.sendAMessage} primary onPress={onMessage} />
        <CallButton label={t.close} onPress={onClose} />
      </View>
    </View>
  );
}

function Notice({ notice }: { notice: CallNotice }) {
  const styles = useStyles();
  return (
    <View style={styles.notice} accessibilityLiveRegion="polite">
      <CallText style={styles.noticeText}>{notice.text}</CallText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t.enrollOpenSettings}
        style={({ pressed }) => [styles.noticeButton, pressed && styles.pressed]}
        onPress={notice.onSettings}
      >
        <CallText style={styles.noticeButtonText}>{t.enrollOpenSettings}</CallText>
      </Pressable>
    </View>
  );
}

function QuietStage({ name, look }: { name: string; look: CallLook }) {
  const styles = useStyles();
  const disc = discColors(look);
  return (
    <View style={[styles.fill, styles.quietStage]}>
      <View style={[styles.noAnswerDisc, { backgroundColor: disc.background }]}>
        <Text allowFontScaling={false} style={[styles.ringInitial, { color: disc.ink }]}>
          {initialOf(name)}
        </Text>
      </View>
    </View>
  );
}

function TileGrid({ tiles, top, bottom }: { tiles: readonly CallTile[]; top: number; bottom: number }) {
  const styles = useStyles();
  const { width, height } = useWindowDimensions();
  const grid = gridFor(tiles.length, width - space.lg * 2 + GRID_GAP * 2, height - top - bottom);
  return (
    <View style={[styles.grid, { top, bottom }]}>
      {tiles.map((tile) => (
        <View key={tile.id} style={[styles.tile, { width: grid.tileWidth, height: grid.tileHeight }]}>
          {tile.video ?? <QuietTile tile={tile} />}
          {tile.speaking && <View pointerEvents="none" style={styles.tileSpeaking} />}
          <View style={styles.chip}>
            {!tile.micOn && <Icon name="micOff" color={callColor.ink} size={CHIP_ICON} />}
            <CallText style={styles.chipText} maxScale={1.3}>
              {tile.name}
            </CallText>
          </View>
        </View>
      ))}
    </View>
  );
}

function QuietTile({ tile }: { tile: CallTile }) {
  const styles = useStyles();
  const disc = discColors(tile.look);
  return (
    <View style={[styles.fill, styles.quietTile]}>
      <View style={[styles.quietDisc, { backgroundColor: disc.background }]}>
        <Text allowFontScaling={false} style={[styles.quietInitial, { color: disc.ink }]}>
          {initialOf(tile.name)}
        </Text>
      </View>
    </View>
  );
}

function Control({
  icon,
  label,
  on,
  onPress,
}: {
  icon: IconName;
  label: string;
  on: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: on }}
      style={({ pressed }) => [styles.control, on && styles.controlOn, pressed && styles.pressed]}
      onPress={() => {
        haptic.select();
        onPress();
      }}
    >
      <Icon name={icon} color={on ? callColor.onControlOn : callColor.ink} size={CONTROL_ICON} />
    </Pressable>
  );
}

function LabeledControl({
  icon,
  label,
  accessibilityLabel,
  on,
  onPress,
}: {
  icon: IconName;
  label: string;
  accessibilityLabel: string;
  on: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.labeled}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected: on }}
        style={({ pressed }) => [
          styles.control,
          styles.controlRing,
          on && styles.controlOn,
          pressed && styles.pressed,
        ]}
        onPress={() => {
          haptic.select();
          onPress();
        }}
      >
        <Icon name={icon} color={on ? callColor.onControlOn : callColor.ink} size={CONTROL_ICON} />
      </Pressable>
      <CallText style={styles.controlLabel} maxScale={CONTROL_LABEL_MAX_SCALE}>
        {label}
      </CallText>
    </View>
  );
}

function HangUp({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.hangUp, pressed && styles.pressed]}
      onPress={() => {
        haptic.press();
        onPress();
      }}
    >
      <Icon name="hangUp" color={callColor.onEnd} size={HANG_UP_ICON} />
    </Pressable>
  );
}

function CallButton({ label, primary, onPress }: { label: string; primary?: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.callButton,
        primary && styles.callButtonPrimary,
        pressed && styles.pressed,
      ]}
      onPress={onPress}
    >
      <CallText style={[styles.callButtonText, primary ? styles.callButtonTextPrimary : {}]}>
        {label}
      </CallText>
    </Pressable>
  );
}

const absolute = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

const useStyles = makeStyles(() => ({
  stage: {
    flex: 1,
    backgroundColor: callColor.ground,
  },
  fill: {
    ...absolute,
  },
  scrim: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: SCRIM_HEIGHT,
    backgroundImage: `linear-gradient(to top, ${callColor.scrim}, rgba(10, 15, 28, 0))`,
  },
  pressed: {
    opacity: 0.7,
  },
  ringingBody: {
    alignItems: "center",
    gap: space.xxl,
    paddingHorizontal: space.section,
    paddingBottom: 280,
  },
  secure: {
    minHeight: size.touch,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  secureText: {
    fontSize: type.footnote.fontSize,
    color: callColor.inkSoft,
  },
  ring: {
    width: RING_SIZE,
    height: RING_SIZE,
    marginTop: space.section,
  },
  ringCircle: {
    position: "absolute",
    borderRadius: RING_SIZE,
    borderWidth: RING_WIDTH,
    borderColor: callColor.ring,
  },
  ringOuter: {
    ...absolute,
    opacity: RING_FAINT,
  },
  ringInner: {
    top: RING_INNER_INSET,
    right: RING_INNER_INSET,
    bottom: RING_INNER_INSET,
    left: RING_INNER_INSET,
    opacity: RING_STRONG,
  },
  ringDisc: {
    position: "absolute",
    top: RING_DISC_INSET,
    right: RING_DISC_INSET,
    bottom: RING_DISC_INSET,
    left: RING_DISC_INSET,
    borderRadius: RING_SIZE,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: `0 0 0 3px ${callColor.discEdge}`,
  },
  ringInitial: {
    fontSize: DISC_INITIAL,
    fontWeight: "600",
  },
  ringingText: {
    alignItems: "center",
    gap: space.sm,
  },
  ringingName: {
    fontSize: type.largeTitle.fontSize,
    lineHeight: 41,
    fontWeight: "700",
    textAlign: "center",
    color: callColor.ink,
  },
  ringingStatus: {
    fontSize: type.body.fontSize,
    color: callColor.inkSoft,
  },
  ringingTimer: {
    fontSize: type.subheadline.fontSize,
    color: callColor.inkSoft,
    fontVariant: ["tabular-nums"],
  },
  self: {
    position: "absolute",
    right: space.edge,
    width: SELF_WIDTH,
    height: SELF_HEIGHT,
    borderRadius: space.edge,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: callColor.self,
    boxShadow: `0 0 0 1.5px ${callColor.selfEdge}, 0 6px 20px rgba(0, 0, 0, 0.4)`,
  },
  selfRinging: {
    backgroundColor: callColor.secondary,
  },
  controlArea: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    gap: 28,
    paddingHorizontal: space.edge,
  },
  controlAreaTight: {
    gap: 22,
  },
  notice: {
    alignSelf: "stretch",
    gap: space.md,
    paddingHorizontal: space.xl,
    paddingVertical: space.lg,
    borderRadius: radius.button,
    borderCurve: "continuous",
    backgroundColor: callColor.disc,
  },
  noticeText: {
    fontSize: type.subheadline.fontSize,
    lineHeight: 21,
    textAlign: "center",
    color: callColor.ink,
  },
  noticeButton: {
    minHeight: size.touch,
    alignItems: "center",
    justifyContent: "center",
  },
  noticeButtonText: {
    fontSize: type.body.fontSize,
    fontWeight: "600",
    color: callColor.primary,
  },
  labeledControls: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 36,
  },
  labeled: {
    alignItems: "center",
    gap: space.sm,
  },
  controls: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: space.xxl,
  },
  control: {
    width: size.control,
    height: size.control,
    borderRadius: size.control / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: callColor.control,
  },
  controlRing: {
    width: size.ringControl,
    height: size.ringControl,
    borderRadius: size.ringControl / 2,
  },
  controlOn: {
    backgroundColor: callColor.controlOn,
  },
  controlLabel: {
    fontSize: type.caption1.fontSize,
    color: callColor.inkSoft,
  },
  hangUp: {
    width: size.hangUp,
    height: size.hangUp,
    borderRadius: size.hangUp / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: callColor.end,
  },
  pillRow: {
    position: "absolute",
    left: space.edge,
    right: space.edge,
    alignItems: "center",
  },
  pill: {
    minHeight: PILL_HEIGHT,
    maxWidth: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
    columnGap: space.md,
    paddingHorizontal: space.xl,
    paddingVertical: space.xs,
    borderRadius: PILL_HEIGHT / 2,
    backgroundColor: callColor.pill,
  },
  pillSolid: {
    backgroundColor: callColor.disc,
  },
  pillName: {
    fontSize: type.subheadline.fontSize,
    fontWeight: "600",
    color: callColor.ink,
  },
  pillSoft: {
    fontSize: type.subheadline.fontSize,
    color: callColor.inkSoft,
  },
  tabular: {
    fontVariant: ["tabular-nums"],
  },
  grid: {
    position: "absolute",
    left: space.lg - GRID_GAP,
    right: space.lg - GRID_GAP,
    flexDirection: "row",
    flexWrap: "wrap",
    alignContent: "center",
    justifyContent: "center",
    gap: GRID_GAP,
    padding: GRID_GAP,
  },
  tile: {
    borderRadius: radius.bubble,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: callColor.tile,
  },
  tileSpeaking: {
    ...absolute,
    borderRadius: radius.bubble,
    borderWidth: 3,
    borderColor: callColor.speaking,
  },
  quietStage: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: callColor.tile,
  },
  quietTile: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: callColor.disc,
  },
  quietDisc: {
    width: QUIET_DISC,
    height: QUIET_DISC,
    borderRadius: QUIET_DISC / 2,
    alignItems: "center",
    justifyContent: "center",
  },
  quietInitial: {
    fontSize: QUIET_INITIAL,
    fontWeight: "600",
  },
  chip: {
    position: "absolute",
    left: space.gap,
    bottom: space.gap,
    maxWidth: "85%",
    minHeight: CHIP_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: space.gap,
    borderRadius: CHIP_HEIGHT / 2,
    backgroundColor: callColor.chip,
  },
  chipText: {
    flexShrink: 1,
    fontSize: type.footnote.fontSize,
    fontWeight: "600",
    color: callColor.ink,
  },
  noAnswer: {
    paddingHorizontal: space.section,
  },
  noAnswerBody: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.xxl,
  },
  noAnswerDisc: {
    width: NO_ANSWER_DISC,
    height: NO_ANSWER_DISC,
    borderRadius: NO_ANSWER_DISC / 2,
    alignItems: "center",
    justifyContent: "center",
    boxShadow: `0 0 0 3px ${callColor.discEdge}`,
  },
  noAnswerBadge: {
    position: "absolute",
    right: 0,
    bottom: 4,
    width: NO_ANSWER_BADGE,
    height: NO_ANSWER_BADGE,
    borderRadius: NO_ANSWER_BADGE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: callColor.ground,
  },
  noAnswerBadgeInner: {
    width: NO_ANSWER_BADGE_INNER,
    height: NO_ANSWER_BADGE_INNER,
    borderRadius: NO_ANSWER_BADGE_INNER / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: callColor.discEdge,
  },
  noAnswerTitle: {
    marginTop: space.md,
    fontSize: type.title1.fontSize,
    lineHeight: 32,
    fontWeight: "700",
    textAlign: "center",
    color: callColor.ink,
  },
  noAnswerText: {
    maxWidth: 320,
    fontSize: type.body.fontSize,
    lineHeight: 24,
    textAlign: "center",
    color: callColor.inkMuted,
  },
  noAnswerNote: {
    maxWidth: 320,
    fontSize: type.subheadline.fontSize,
    lineHeight: 21,
    textAlign: "center",
    color: callColor.inkSoft,
  },
  noAnswerActions: {
    gap: space.gap,
  },
  callButton: {
    minHeight: size.button,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.xxl,
    paddingVertical: space.md,
    borderRadius: radius.button,
    borderCurve: "continuous",
    backgroundColor: callColor.secondary,
  },
  callButtonPrimary: {
    backgroundColor: callColor.primary,
  },
  callButtonText: {
    fontSize: type.body.fontSize,
    fontWeight: "600",
    textAlign: "center",
    color: callColor.ink,
  },
  callButtonTextPrimary: {
    color: callColor.onPrimary,
  },
}));
