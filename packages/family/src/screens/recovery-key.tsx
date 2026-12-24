import { KeyboardAvoidingView, ScrollView, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { UnlockFailure } from "../e2ee";
import { haptic } from "../haptics";
import { Icon } from "../Icon";
import { appStrings } from "../i18n";
import { makeStyles, radius, space, useTheme } from "../theme";
import { AppText, Button, ErrorNote, FieldLabel, monoText, TextAction, TextField } from "../ui";

const t = appStrings();

const KEY_ICON_SIZE = 28;
const KEY_BADGE_SIZE = 52;

const UNLOCK_NOTES: Record<UnlockFailure, string> = {
  mismatch: t.unlockFailed,
  unreachable: t.unlockUnreachable,
};

export function ShowKeyView({
  rows,
  copied,
  kept,
  onCopy,
  onSave,
  onToggleKept,
  onContinue,
}: {
  rows: readonly string[];
  copied: boolean;
  kept: boolean;
  onCopy: () => void;
  onSave: () => void;
  onToggleKept: (kept: boolean) => void;
  onContinue: () => void;
}) {
  const styles = useStyles();
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + space.md }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.intro}>
          <View style={styles.badge}>
            <Icon name="key" color={color.onPrimary} size={KEY_ICON_SIZE} />
          </View>
          <AppText variant="largeTitle" accessibilityRole="header">
            {t.keyTitle}
          </AppText>
          <AppText>{t.keyBody}</AppText>
          <AppText variant="subheadline" tone="soft">
            {t.keyWarning}
          </AppText>
        </View>
        <View style={styles.keyCard} accessible accessibilityLabel={rows.join(" ")}>
          {rows.map((row) => (
            <AppText key={row} variant="title3" style={[styles.keyRow, monoText]} selectable>
              {row}
            </AppText>
          ))}
        </View>
        <View style={styles.pair}>
          <Button
            variant="tertiary"
            icon={copied ? "copied" : "copy"}
            label={copied ? t.keyCopied : t.keyCopy}
            onPress={() => {
              haptic.success();
              onCopy();
            }}
            style={styles.half}
          />
          <Button variant="tertiary" icon="share" label={t.keySave} onPress={onSave} style={styles.half} />
        </View>
        <AppText variant="footnote" tone="soft" style={styles.inset}>
          {t.keySaveHint}
        </AppText>
      </ScrollView>
      <View style={styles.footer}>
        <View style={styles.toggle}>
          <AppText style={styles.toggleLabel} nativeID="kept-label">
            {t.keyKept}
          </AppText>
          <Switch
            value={kept}
            onValueChange={onToggleKept}
            trackColor={{ true: color.accent }}
            accessibilityLabelledBy="kept-label"
            accessibilityLabel={t.keyKept}
          />
        </View>
        <Button label={t.continue} disabled={!kept} onPress={onContinue} />
      </View>
    </View>
  );
}

export function EnterKeyView({
  value,
  failure,
  pending,
  canPaste,
  onChange,
  onPaste,
  onUnlock,
  onLater,
  onLost,
}: {
  value: string;
  failure: UnlockFailure | null;
  pending: boolean;
  canPaste: boolean;
  onChange: (value: string) => void;
  onPaste: () => void;
  onUnlock: () => void;
  onLater: () => void;
  onLost: () => void;
}) {
  const styles = useStyles();
  const unreachable = failure === "unreachable";
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + space.md }]}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.intro}>
          <AppText variant="largeTitle" accessibilityRole="header">
            {t.unlockTitle}
          </AppText>
          <AppText>{t.unlockBody}</AppText>
        </View>
        <View style={styles.field}>
          <FieldLabel text={t.keyLabel} />
          <TextField
            accessibilityLabel={t.keyLabel}
            value={value}
            onChangeText={onChange}
            failed={failure === "mismatch"}
            multiline
            scrollEnabled={false}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            editable={!pending}
            style={[styles.keyInput, monoText]}
          />
          <ErrorNote text={failure === null ? null : UNLOCK_NOTES[failure]} />
          {canPaste && <TextAction label={t.paste} icon="paste" onPress={onPaste} />}
        </View>
      </ScrollView>
      <View style={styles.footerTight}>
        <Button
          label={unreachable ? t.tryAgain : t.unlock}
          pending={pending}
          disabled={value.trim().length === 0}
          onPress={onUnlock}
        />
        <Button label={t.later} variant="link" onPress={onLater} />
        {!unreachable && (
          <>
            <Button label={t.unlockLost} variant="link" onPress={onLost} />
            <AppText variant="footnote" tone="soft" style={styles.centered}>
              {t.unlockLostHint}
            </AppText>
          </>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

export function ResetKeyView({
  stopped,
  onRetry,
  onLater,
}: {
  stopped: "cancelled" | "failed" | null;
  onRetry: () => void;
  onLater: () => void;
}) {
  const styles = useStyles();
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  const note = stopped === "cancelled" ? t.resetCancelled : stopped === "failed" ? t.resetFailed : null;
  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + space.md }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.intro}>
          <View style={styles.badge}>
            <Icon name="key" color={color.onPrimary} size={KEY_ICON_SIZE} />
          </View>
          <AppText variant="largeTitle" accessibilityRole="header">
            {t.resetTitle}
          </AppText>
          <AppText>{t.resetBody}</AppText>
        </View>
      </ScrollView>
      <View style={styles.footerTight}>
        <ErrorNote text={note} />
        <Button
          label={stopped ? t.tryAgain : t.unlockLostConfirm}
          pending={stopped === null}
          onPress={onRetry}
        />
        {stopped && <Button label={t.later} variant="link" onPress={onLater} />}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ color }) => ({
  screen: {
    flex: 1,
    paddingHorizontal: space.edge,
    backgroundColor: color.ground,
  },
  content: {
    gap: space.edge,
    paddingTop: space.section,
    paddingBottom: space.edge,
  },
  intro: {
    gap: space.gap,
    paddingHorizontal: space.xs,
  },
  badge: {
    width: KEY_BADGE_SIZE,
    height: KEY_BADGE_SIZE,
    marginBottom: space.sm,
    borderRadius: radius.button,
    borderCurve: "continuous",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.primary,
  },
  keyCard: {
    gap: space.lg,
    paddingVertical: space.xxl,
    paddingHorizontal: space.edge,
    borderRadius: radius.button,
    borderCurve: "continuous",
    backgroundColor: color.surface,
  },
  keyRow: {
    textAlign: "center",
    letterSpacing: 0.8,
  },
  pair: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.gap,
  },
  half: {
    flexGrow: 1,
    flexBasis: 140,
  },
  inset: {
    paddingHorizontal: space.xs,
  },
  footer: {
    gap: space.lg,
  },
  footerTight: {
    gap: space.sm,
  },
  toggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    paddingVertical: space.lg,
    paddingHorizontal: space.edge,
    borderRadius: radius.input,
    borderCurve: "continuous",
    backgroundColor: color.surface,
  },
  toggleLabel: {
    flex: 1,
  },
  field: {
    gap: space.md,
  },
  keyInput: {
    minHeight: 110,
    textAlignVertical: "top",
    letterSpacing: 0.5,
  },
  centered: {
    textAlign: "center",
    paddingHorizontal: space.md,
  },
}));
