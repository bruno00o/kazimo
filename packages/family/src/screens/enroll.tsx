import type { FrameLanguage } from "@kazimo/shared";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { EnrollFailure, EnrollStage } from "../enrollment";
import { Icon } from "../Icon";
import { appStrings, type Strings } from "../i18n";
import { makeStyles, space, useTheme } from "../theme";
import {
  AppText,
  Avatar,
  Button,
  FieldLabel,
  Hint,
  SheetAvoider,
  SheetHeader,
  TextAction,
  TextField,
} from "../ui";
import { LanguageList } from "./language-picker";

const t = appStrings();

const FRAME_AVATAR = 72;
const STEP_ICON = 20;
const FAILURE_ICON = 44;

const STEPS: readonly { stage: Exclude<EnrollStage, "finding">; label: keyof Strings }[] = [
  { stage: "authorizing", label: "enrollStageAuthorizing" },
  { stage: "creating", label: "enrollStageCreating" },
  { stage: "sending", label: "enrollStageSending" },
  { stage: "connecting", label: "enrollStageConnecting" },
];

export function EnrollFindingView({ onCancel }: { onCancel: () => void }) {
  const styles = useStyles();
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.sheet, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.md }]}
    >
      <SheetHeader title={t.enrollTitle} leading={<TextAction label={t.cancel} onPress={onCancel} />} />
      <View style={styles.centered}>
        <ActivityIndicator color={color.accent} size="large" />
        <AppText tone="soft" style={styles.centerText}>
          {t.enrollFinding}
        </AppText>
      </View>
    </View>
  );
}

export function EnrollSetupView({
  name,
  lang,
  onName,
  onLang,
  onCancel,
  onSubmit,
}: {
  name: string;
  lang: FrameLanguage;
  onName: (value: string) => void;
  onLang: (value: FrameLanguage) => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const ready = name.trim().length > 0;
  return (
    <SheetAvoider
      style={[styles.sheet, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.md }]}
    >
      <SheetHeader title={t.enrollTitle} leading={<TextAction label={t.cancel} onPress={onCancel} />} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.found}>
          <Avatar name={name.trim() || t.theFrame} look={{ kind: "frame" }} size={FRAME_AVATAR} />
          <AppText variant="title2" accessibilityRole="header" style={styles.centerText}>
            {t.enrollFound}
          </AppText>
          <AppText tone="soft" style={styles.centerText}>
            {t.enrollFoundBody}
          </AppText>
        </View>
        <View style={styles.field}>
          <TextField
            label={t.enrollName}
            value={name}
            onChangeText={onName}
            placeholder={t.enrollNamePlaceholder}
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="done"
          />
          <Hint text={t.enrollNameHint} />
        </View>
        <View style={styles.field}>
          <FieldLabel text={t.frameLanguage} />
          <LanguageList selected={lang} onSelect={onLang} />
          <Hint text={t.frameLanguageHint} />
        </View>
      </ScrollView>
      <Button label={t.enrollAction} disabled={!ready} onPress={onSubmit} />
    </SheetAvoider>
  );
}

const stepIndex = (stage: EnrollStage) => STEPS.findIndex((step) => step.stage === stage);

export function EnrollProgressView({ stage, frameName }: { stage: EnrollStage; frameName: string }) {
  const styles = useStyles();
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  const current = stepIndex(stage);
  return (
    <View
      style={[styles.sheet, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.md }]}
    >
      <SheetHeader title={t.enrollTitle} />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.found}>
          <Avatar name={frameName} look={{ kind: "frame" }} size={FRAME_AVATAR} />
          <AppText variant="title3" style={styles.centerText}>
            {frameName}
          </AppText>
        </View>
        <View style={styles.steps} accessibilityLiveRegion="polite">
          {STEPS.map((step, index) => {
            const done = index < current;
            const active = index === current;
            return (
              <View key={step.stage} style={styles.step}>
                <View style={styles.stepMark}>
                  {done ? (
                    <Icon name="sent" color={color.accent} size={STEP_ICON} />
                  ) : active ? (
                    <ActivityIndicator color={color.accent} />
                  ) : (
                    <Icon name="unselected" color={color.inkFaint} size={STEP_ICON} />
                  )}
                </View>
                <AppText tone={done || active ? "ink" : "faint"}>{t[step.label]}</AppText>
              </View>
            );
          })}
        </View>
        <Hint text={t.enrollWorkingHint} />
      </ScrollView>
    </View>
  );
}

const failureCopy = (failure: EnrollFailure): { title: string; body: string } => {
  switch (failure) {
    case "lan-unreachable":
      return { title: t.enrollFailLanTitle, body: t.enrollFailLan };
    case "already-enrolled":
      return { title: t.enrollFailEnrolledTitle, body: t.enrollFailEnrolled };
    case "no-admin-api":
      return { title: t.enrollFailNoAdminTitle, body: t.enrollFailNoAdmin };
    case "server-too-old":
      return { title: t.enrollFailNoAdminTitle, body: t.enrollFailTooOld };
    case "not-allowed":
      return { title: t.enrollFailNotAllowedTitle, body: t.enrollFailNotAllowed };
    case "frame-offline":
      return { title: t.enrollFailOfflineTitle, body: t.enrollFailOffline };
    default:
      return { title: t.enrollFailTitle, body: t.enrollFail };
  }
};

export function EnrollFailureView({
  failure,
  onRetry,
  onSettings,
  onClose,
}: {
  failure: EnrollFailure;
  onRetry: (() => void) | null;
  onSettings: (() => void) | null;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  const copy = failureCopy(failure);
  return (
    <View
      style={[styles.sheet, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.md }]}
    >
      <SheetHeader title={t.enrollTitle} leading={<TextAction label={t.close} onPress={onClose} />} />
      <ScrollView contentContainerStyle={styles.failure}>
        <Icon name="failed" color={color.danger} size={FAILURE_ICON} />
        <AppText variant="title2" accessibilityRole="header" style={styles.centerText}>
          {copy.title}
        </AppText>
        <AppText tone="soft" style={styles.centerText}>
          {copy.body}
        </AppText>
      </ScrollView>
      <View style={styles.actions}>
        {onRetry && <Button label={t.tryAgain} onPress={onRetry} />}
        {onSettings && <Button label={t.enrollOpenSettings} variant="secondary" onPress={onSettings} />}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ color }) => ({
  sheet: {
    flex: 1,
    paddingHorizontal: space.edge,
    backgroundColor: color.ground,
  },
  body: {
    gap: space.xl,
    paddingTop: space.md,
    paddingBottom: space.section,
  },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.lg,
  },
  centerText: {
    textAlign: "center",
  },
  found: {
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.md,
  },
  field: {
    gap: space.md,
  },
  steps: {
    gap: space.lg,
    paddingHorizontal: space.md,
  },
  step: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
  },
  stepMark: {
    width: STEP_ICON + space.sm,
    alignItems: "center",
  },
  failure: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.edge,
    paddingHorizontal: space.md,
  },
  actions: {
    gap: space.md,
  },
}));
