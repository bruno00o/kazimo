import { type PersonTint, tonesOf } from "@kazimo/shared";
import { Image } from "expo-image";
import { type ReactNode, useEffect, useState } from "react";
import {
  ActivityIndicator,
  type ColorValue,
  Keyboard,
  type KeyboardEvent,
  Pressable,
  type StyleProp,
  Text,
  TextInput,
  type TextInputProps,
  type TextProps,
  View,
  type ViewStyle,
} from "react-native";
import { Icon, type IconName } from "./Icon";
import { useMediaUri } from "./media-context";
import {
  makeStyles,
  maxScale,
  mono,
  type Palette,
  radius,
  size,
  space,
  type TextVariant,
  type,
  useIconScale,
  useTheme,
} from "./theme";

const AVATAR_EDGE = 128;
const AVATAR_TRANSITION_MS = 150;
const INITIAL_RATIO = 0.44;
const PAIR_RATIO = 0.65;
const PRESSED_OPACITY = 0.7;
const DISABLED_OPACITY = 0.45;
const BUTTON_ICON_SIZE = 20;
const NOTE_ICON_SIZE = 18;
const BAR_ICON_SIZE = 24;

type Tone = "ink" | "soft" | "faint" | "accent" | "danger" | "onPrimary" | "onAccent";

const toneColor = (color: Palette, tone: Tone): string =>
  ({
    ink: color.ink,
    soft: color.inkSoft,
    faint: color.inkFaint,
    accent: color.accent,
    danger: color.danger,
    onPrimary: color.onPrimary,
    onAccent: color.onAccent,
  })[tone];

export function AppText({
  variant = "body",
  tone = "ink",
  style,
  ...props
}: TextProps & { variant?: TextVariant; tone?: Tone }) {
  const { color } = useTheme();
  return (
    <Text
      maxFontSizeMultiplier={maxScale[variant]}
      style={[type[variant], { color: toneColor(color, tone) }, style]}
      {...props}
    />
  );
}

const BAR_SCALE = 1.35;

type ButtonVariant = "primary" | "secondary" | "tertiary" | "link";

export function Button({
  label,
  icon,
  variant = "primary",
  pending,
  disabled,
  onPress,
  style,
}: {
  label: string;
  icon?: IconName;
  variant?: ButtonVariant;
  pending?: boolean;
  disabled?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const { color } = useTheme();
  const iconScale = useIconScale();
  const inactive = Boolean(disabled || pending);
  const ink: Record<ButtonVariant, string> = {
    primary: color.onPrimary,
    secondary: color.ink,
    tertiary: color.ink,
    link: color.accent,
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy: Boolean(pending) }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        styles[variant],
        pressed && { opacity: PRESSED_OPACITY },
        disabled && { opacity: DISABLED_OPACITY },
        style,
      ]}
    >
      {pending ? (
        <ActivityIndicator color={ink[variant]} />
      ) : (
        icon && <Icon name={icon} color={ink[variant]} size={Math.round(BUTTON_ICON_SIZE * iconScale)} />
      )}
      <AppText
        variant={variant === "link" ? "subheadline" : "headline"}
        style={[styles.buttonLabel, { color: ink[variant] }, variant === "tertiary" && styles.tertiaryLabel]}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

export function BarButton({
  icon,
  label,
  onPress,
  color,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: ColorValue;
}) {
  const styles = useStyles();
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={space.xs}
      style={({ pressed }) => [styles.barButton, pressed && { opacity: PRESSED_OPACITY }]}
    >
      <Icon name={icon} color={color ?? theme.color.accent} size={BAR_ICON_SIZE} />
    </Pressable>
  );
}

export function TextAction({
  label,
  onPress,
  strong,
  disabled,
  icon,
}: {
  label: string;
  onPress: () => void;
  strong?: boolean;
  disabled?: boolean;
  icon?: IconName;
}) {
  const styles = useStyles();
  const { color } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.textAction, pressed && { opacity: PRESSED_OPACITY }]}
    >
      {icon && <Icon name={icon} color={disabled ? color.inkFaint : color.accent} size={NOTE_ICON_SIZE} />}
      <AppText
        variant={strong ? "headline" : "body"}
        tone={disabled ? "faint" : "accent"}
        numberOfLines={1}
        maxFontSizeMultiplier={BAR_SCALE}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

export function SheetHeader({
  title,
  leading,
  trailing,
}: {
  title: string;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View style={styles.sheetHeader}>
      <View style={styles.sheetSide}>{leading}</View>
      <AppText
        variant="headline"
        numberOfLines={1}
        maxFontSizeMultiplier={BAR_SCALE}
        style={styles.sheetTitle}
        accessibilityRole="header"
      >
        {title}
      </AppText>
      <View style={[styles.sheetSide, styles.sheetSideEnd]}>{trailing}</View>
    </View>
  );
}

export function FieldLabel({ text, nativeID }: { text: string; nativeID?: string }) {
  const styles = useStyles();
  return (
    <AppText variant="footnote" tone="soft" style={styles.caps} nativeID={nativeID}>
      {text}
    </AppText>
  );
}

export function TextField({
  label,
  failed,
  code,
  style,
  ...input
}: TextInputProps & { label?: string; failed?: boolean; code?: boolean }) {
  const styles = useStyles();
  const { color } = useTheme();
  return (
    <View style={styles.field}>
      {label && <FieldLabel text={label} />}
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={color.inkFaint}
        selectionColor={color.accent}
        style={[styles.input, code && styles.codeInput, failed && styles.inputFailed, style]}
        {...input}
      />
    </View>
  );
}

export function ErrorNote({ text }: { text: string | null }) {
  const styles = useStyles();
  const { color } = useTheme();
  if (text === null) return null;
  return (
    <View style={styles.note} accessibilityRole="alert">
      <Icon name="failed" color={color.danger} size={NOTE_ICON_SIZE} />
      <AppText variant="subheadline" tone="danger" style={styles.noteText}>
        {text}
      </AppText>
    </View>
  );
}

export function Hint({ text, style }: { text: string; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return (
    <View style={[styles.hint, style]}>
      <AppText variant="footnote" tone="soft">
        {text}
      </AppText>
    </View>
  );
}

export function SectionHeader({ text }: { text: string }) {
  const styles = useStyles();
  return (
    <AppText variant="footnote" tone="soft" style={[styles.caps, styles.section]} accessibilityRole="header">
      {text}
    </AppText>
  );
}

export function Group({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return <View style={[styles.group, style]}>{children}</View>;
}

export function GroupRow({
  leading,
  children,
  trailing,
  last,
  onPress,
  accessibilityLabel,
  height = size.bar - space.xs,
}: {
  leading?: ReactNode;
  children: ReactNode;
  trailing?: ReactNode;
  last?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  height?: number;
}) {
  const styles = useStyles();
  const content = (
    <>
      {leading}
      <View style={[styles.rowBody, { minHeight: height }, !last && styles.rowSeparated]}>
        <View style={styles.rowMain}>{children}</View>
        {trailing}
      </View>
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: PRESSED_OPACITY }]}
    >
      {content}
    </Pressable>
  );
}

export const initialOf = (name: string): string => (name.trim()[0] ?? "?").toUpperCase();

export type AvatarLook =
  | { kind: "person"; tint: PersonTint }
  | { kind: "frame" }
  | { kind: "group"; members: readonly { name: string; tint: PersonTint }[] };

export function Avatar({
  name,
  look,
  size: edge,
  mxc = null,
}: {
  name: string;
  look: AvatarLook;
  size: number;
  mxc?: string | null;
}) {
  const styles = useStyles();
  const { color } = useTheme();
  const uri = useMediaUri(mxc === null ? null : { mxc, json: null }, AVATAR_EDGE);
  const round = { width: edge, height: edge, borderRadius: edge / 2 };
  if (uri !== null) {
    return (
      <Image
        source={{ uri }}
        style={round}
        contentFit="cover"
        cachePolicy="memory-disk"
        transition={AVATAR_TRANSITION_MS}
        accessibilityLabel={name}
      />
    );
  }
  if (look.kind === "group") {
    const [first, second] = look.members;
    if (first && second) {
      const small = Math.round(edge * PAIR_RATIO);
      return (
        <View style={{ width: edge, height: edge }} accessibilityLabel={name}>
          <Disc name={first.name} background={tonesOf(first.tint).light} ink={color.onPerson} edge={small} />
          <View style={[styles.pairSecond, { borderRadius: small, borderColor: color.surface }]}>
            <Disc
              name={second.name}
              background={tonesOf(second.tint).light}
              ink={color.onPerson}
              edge={small}
            />
          </View>
        </View>
      );
    }
    return (
      <View style={[styles.center, round, { backgroundColor: color.fill }]} accessibilityLabel={name}>
        <Icon name="group" color={color.ink} size={Math.round(edge * 0.5)} />
      </View>
    );
  }
  const background = look.kind === "frame" ? color.frameDisc : tonesOf(look.tint).light;
  const ink = look.kind === "frame" ? color.onFrameDisc : color.onPerson;
  return <Disc name={name} background={background} ink={ink} edge={edge} />;
}

function Disc({
  name,
  background,
  ink,
  edge,
}: {
  name: string;
  background: string;
  ink: string;
  edge: number;
}) {
  const styles = useStyles();
  return (
    <View
      style={[
        styles.center,
        { width: edge, height: edge, borderRadius: edge / 2, backgroundColor: background },
      ]}
      accessibilityLabel={name}
    >
      <Text
        allowFontScaling={false}
        style={[styles.initial, { color: ink, fontSize: Math.round(edge * INITIAL_RATIO) }]}
      >
        {initialOf(name)}
      </Text>
    </View>
  );
}

export const monoText = { fontFamily: mono } as const;

const useStyles = makeStyles(({ color }) => ({
  button: {
    minHeight: size.button,
    paddingHorizontal: space.xxl,
    paddingVertical: space.md,
    borderRadius: radius.button,
    borderCurve: "continuous",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.md,
  },
  primary: {
    backgroundColor: color.primary,
  },
  secondary: {
    minHeight: size.input,
    backgroundColor: color.fill,
  },
  tertiary: {
    minHeight: size.buttonSmall,
    borderRadius: radius.input,
    backgroundColor: color.separator,
  },
  link: {
    minHeight: size.touch,
    backgroundColor: "transparent",
  },
  buttonLabel: {
    textAlign: "center",
    flexShrink: 1,
  },
  tertiaryLabel: {
    fontSize: type.callout.fontSize,
  },
  barButton: {
    width: size.touch,
    height: size.touch,
    alignItems: "center",
    justifyContent: "center",
  },
  textAction: {
    minHeight: size.touch,
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.xs,
  },
  sheetHeader: {
    minHeight: size.touch,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
  },
  sheetSide: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  sheetSideEnd: {
    justifyContent: "flex-end",
  },
  sheetTitle: {
    flexShrink: 1,
    textAlign: "center",
  },
  caps: {
    paddingHorizontal: space.edge,
    textTransform: "uppercase",
    letterSpacing: 0.26,
  },
  section: {
    paddingTop: space.xl,
    paddingBottom: space.xs,
  },
  field: {
    gap: space.md,
  },
  input: {
    minHeight: size.input,
    paddingHorizontal: space.edge,
    paddingVertical: space.lg,
    borderRadius: radius.input,
    borderCurve: "continuous",
    borderWidth: 2,
    borderColor: "transparent",
    backgroundColor: color.surface,
    color: color.ink,
    ...type.body,
  },
  codeInput: {
    fontFamily: mono,
    fontWeight: "600",
    letterSpacing: 1,
  },
  inputFailed: {
    borderColor: color.danger,
  },
  note: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.md,
    paddingHorizontal: space.edge,
    paddingTop: space.xs,
  },
  noteText: {
    flex: 1,
  },
  hint: {
    paddingHorizontal: space.edge,
  },
  group: {
    borderRadius: radius.group,
    borderCurve: "continuous",
    overflow: "hidden",
    backgroundColor: color.surface,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    paddingLeft: space.edge,
  },
  rowBody: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingRight: space.edge,
    paddingVertical: space.sm,
  },
  rowMain: {
    flex: 1,
  },
  rowSeparated: {
    borderBottomWidth: 0.5,
    borderBottomColor: color.separator,
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  initial: {
    fontWeight: "600",
  },
  pairSecond: {
    position: "absolute",
    right: -2,
    bottom: -2,
    borderWidth: 2,
  },
}));

export function SheetAvoider({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const [overlap, setOverlap] = useState(() => Keyboard.metrics()?.height ?? 0);
  useEffect(() => {
    const follow = (event: KeyboardEvent) => setOverlap(event.endCoordinates.height);
    const subscriptions = [
      Keyboard.addListener("keyboardWillShow", follow),
      Keyboard.addListener("keyboardWillChangeFrame", follow),
      Keyboard.addListener("keyboardWillHide", () => setOverlap(0)),
    ];
    return () => {
      for (const subscription of subscriptions) subscription.remove();
    };
  }, []);
  return <View style={[style, overlap > 0 && { paddingBottom: overlap + space.md }]}>{children}</View>;
}
