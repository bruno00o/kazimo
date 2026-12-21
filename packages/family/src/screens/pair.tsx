import { type ReactNode, useEffect } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { haptic } from "../haptics";
import { Icon } from "../Icon";
import { appStrings } from "../i18n";
import { callColor, makeStyles, mono, radius, size, space, type, useTheme } from "../theme";
import {
  AppText,
  Avatar,
  Button,
  ErrorNote,
  FieldLabel,
  SheetAvoider,
  SheetHeader,
  TextAction,
  TextField,
} from "../ui";

const t = appStrings();

const VIEWFINDER = 264;
const CORNER = 44;
const CORNER_WIDTH = 5;
const CORNER_RADIUS = 16;
const DONE_AVATAR = 96;
const KEYBOARD_ICON = 20;
const SCAN_MAX_SCALE = 1.6;
const CODE_SIZE = 26;
const CODE_LINE = 32;
const CODE_MAX_SCALE = 1.5;

export function PairScanView({
  camera,
  checking,
  failed,
  onCancel,
  onManual,
  onCancelCheck,
}: {
  camera: ReactNode | null;
  checking: boolean;
  failed: boolean;
  onCancel: () => void;
  onManual: () => void;
  onCancelCheck: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.scan}>
      {camera}
      <View style={[styles.scanBar, { paddingTop: insets.top }]}>
        <View style={styles.scanSide}>
          <Pressable accessibilityRole="button" onPress={onCancel} style={styles.scanCancel}>
            <Text style={styles.scanCancelText} maxFontSizeMultiplier={SCAN_MAX_SCALE}>
              {t.cancel}
            </Text>
          </Pressable>
        </View>
        <Text style={styles.scanTitle} maxFontSizeMultiplier={SCAN_MAX_SCALE} accessibilityRole="header">
          {t.pairTitle}
        </Text>
        <View style={styles.scanSide} />
      </View>
      <ScrollView contentContainerStyle={styles.scanBody} bounces={false}>
        <View style={styles.viewfinder} importantForAccessibility="no-hide-descendants">
          <View style={[styles.corner, styles.cornerTopLeft]} />
          <View style={[styles.corner, styles.cornerTopRight]} />
          <View style={[styles.corner, styles.cornerBottomLeft]} />
          <View style={[styles.corner, styles.cornerBottomRight]} />
          {checking && <ActivityIndicator color={callColor.ink} size="large" />}
        </View>
        <View style={styles.scanText}>
          <Text style={styles.scanLead} maxFontSizeMultiplier={SCAN_MAX_SCALE}>
            {checking ? t.pairChecking : t.pairPoint}
          </Text>
          <Text style={[styles.scanHint, failed && styles.scanFailed]} maxFontSizeMultiplier={SCAN_MAX_SCALE}>
            {failed ? t.pairFailed : t.pairPointHint}
          </Text>
        </View>
      </ScrollView>
      <View style={[styles.scanActions, { paddingBottom: insets.bottom + space.md }]}>
        {checking ? (
          <ScanButton label={t.cancel} onPress={onCancelCheck} />
        ) : (
          <ScanButton label={t.pairManual} icon onPress={onManual} />
        )}
      </View>
    </View>
  );
}

function ScanButton({ label, icon, onPress }: { label: string; icon?: boolean; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.scanButton, pressed && styles.pressed]}
    >
      {icon && <Icon name="keyboard" color={callColor.ink} size={KEYBOARD_ICON} />}
      <Text style={styles.scanButtonText} maxFontSizeMultiplier={SCAN_MAX_SCALE}>
        {label}
      </Text>
    </Pressable>
  );
}

export function PairCodeView({
  frameId,
  code,
  failed,
  checking,
  onFrameId,
  onCode,
  onScan,
  onPair,
  onCancelCheck,
}: {
  frameId: string;
  code: string;
  failed: boolean;
  checking: boolean;
  onFrameId: (value: string) => void;
  onCode: (value: string) => void;
  onScan: () => void;
  onPair: () => void;
  onCancelCheck: () => void;
}) {
  const styles = useStyles();
  const { color } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <SheetAvoider
      style={[styles.sheet, { paddingTop: insets.top + space.md, paddingBottom: insets.bottom + space.md }]}
    >
      <SheetHeader
        title={t.pairEnterCode}
        leading={<TextAction label={t.pairScanShort} icon="back" onPress={onScan} />}
      />
      <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
        <AppText style={styles.lead}>{t.pairCodeLead}</AppText>
        <TextField
          label={t.pairFrameId}
          value={frameId}
          onChangeText={onFrameId}
          placeholder={t.pairFrameIdPlaceholder}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!checking}
          returnKeyType="next"
        />
        <View style={styles.codeField}>
          <FieldLabel text={t.pairCode} />
          <TextField
            accessibilityLabel={t.pairCode}
            value={code}
            onChangeText={onCode}
            placeholder={t.pairCodePlaceholder}
            failed={failed}
            code
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!checking}
            returnKeyType="done"
            onSubmitEditing={onPair}
            maxFontSizeMultiplier={CODE_MAX_SCALE}
            style={styles.codeInput}
          />
          <ErrorNote text={failed ? t.pairFailed : null} />
        </View>
        {checking && (
          <View style={styles.checking}>
            <AppText variant="footnote" tone="soft" style={styles.checkingLabel}>
              {t.pairWhileChecking}
            </AppText>
            <View style={styles.checkingLine}>
              <ActivityIndicator color={color.accent} />
              <AppText style={styles.checkingText}>{t.pairChecking}</AppText>
              <TextAction label={t.cancel} onPress={onCancelCheck} />
            </View>
          </View>
        )}
      </ScrollView>
      <Button label={t.pairAction} disabled={checking} onPress={onPair} />
    </SheetAvoider>
  );
}

export function PairDoneView({
  frameName,
  title = t.pairDone,
  body = t.pairDoneBody,
  onDone,
}: {
  frameName: string;
  title?: string;
  body?: string;
  onDone: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    haptic.success();
  }, []);
  return (
    <View style={[styles.sheet, { paddingTop: insets.top, paddingBottom: insets.bottom + space.md }]}>
      <ScrollView contentContainerStyle={styles.done}>
        <Avatar name={frameName} look={{ kind: "frame" }} size={DONE_AVATAR} />
        <AppText variant="title1" style={styles.centered} accessibilityRole="header">
          {title}
        </AppText>
        <AppText tone="soft" style={styles.centered}>
          {body}
        </AppText>
      </ScrollView>
      <Button label={t.continue} onPress={onDone} />
    </View>
  );
}

const corner = {
  position: "absolute",
  width: CORNER,
  height: CORNER,
  borderColor: callColor.ring,
} as const;

const useStyles = makeStyles(({ color }) => ({
  scan: {
    flex: 1,
    backgroundColor: callColor.ground,
  },
  scanBar: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: size.touch,
    paddingHorizontal: space.md,
  },
  scanSide: {
    flex: 1,
  },
  scanTitle: {
    fontSize: type.body.fontSize,
    fontWeight: "600",
    color: callColor.ink,
  },
  scanBody: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.wide,
    paddingHorizontal: space.wide,
    paddingVertical: space.section,
  },
  viewfinder: {
    width: VIEWFINDER,
    height: VIEWFINDER,
    alignItems: "center",
    justifyContent: "center",
  },
  corner: {
    ...corner,
  },
  cornerTopLeft: {
    top: 0,
    left: 0,
    borderTopWidth: CORNER_WIDTH,
    borderLeftWidth: CORNER_WIDTH,
    borderTopLeftRadius: CORNER_RADIUS,
  },
  cornerTopRight: {
    top: 0,
    right: 0,
    borderTopWidth: CORNER_WIDTH,
    borderRightWidth: CORNER_WIDTH,
    borderTopRightRadius: CORNER_RADIUS,
  },
  cornerBottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: CORNER_WIDTH,
    borderLeftWidth: CORNER_WIDTH,
    borderBottomLeftRadius: CORNER_RADIUS,
  },
  cornerBottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: CORNER_WIDTH,
    borderRightWidth: CORNER_WIDTH,
    borderBottomRightRadius: CORNER_RADIUS,
  },
  scanText: {
    alignItems: "center",
    gap: space.md,
  },
  scanLead: {
    fontSize: type.title3.fontSize,
    lineHeight: 26,
    fontWeight: "600",
    textAlign: "center",
    color: callColor.ink,
  },
  scanHint: {
    fontSize: type.subheadline.fontSize,
    lineHeight: 21,
    textAlign: "center",
    color: callColor.inkSoft,
  },
  scanFailed: {
    color: callColor.danger,
  },
  scanActions: {
    paddingHorizontal: space.edge,
  },
  scanButton: {
    minHeight: size.button,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.md,
    paddingHorizontal: space.xxl,
    paddingVertical: space.md,
    borderRadius: radius.button,
    borderCurve: "continuous",
    backgroundColor: callColor.secondary,
  },
  scanButtonText: {
    fontSize: type.body.fontSize,
    fontWeight: "600",
    color: callColor.ink,
  },
  scanCancel: {
    minHeight: size.touch,
    justifyContent: "center",
    paddingHorizontal: space.xs,
    alignSelf: "flex-start",
  },
  scanCancelText: {
    fontSize: type.body.fontSize,
    color: callColor.ink,
  },
  pressed: {
    opacity: 0.7,
  },
  sheet: {
    flex: 1,
    paddingHorizontal: space.edge,
    backgroundColor: color.ground,
  },
  sheetBody: {
    gap: space.xl,
    paddingTop: space.md,
    paddingBottom: space.section,
  },
  lead: {
    paddingHorizontal: space.xs,
  },
  codeField: {
    gap: space.md,
  },
  codeInput: {
    minHeight: 60,
    fontFamily: mono,
    fontSize: CODE_SIZE,
    lineHeight: CODE_LINE,
    textAlign: "center",
    letterSpacing: 2,
  },
  checking: {
    gap: space.gap,
    paddingVertical: space.xl,
    paddingHorizontal: space.edge,
    borderRadius: radius.button,
    borderCurve: "continuous",
    backgroundColor: color.surface,
  },
  checkingLabel: {
    fontWeight: "600",
    textTransform: "uppercase",
  },
  checkingLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
  },
  checkingText: {
    flex: 1,
  },
  done: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.edge,
    paddingHorizontal: space.md,
  },
  centered: {
    textAlign: "center",
  },
}));
