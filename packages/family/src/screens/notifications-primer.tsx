import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fill } from "../format";
import { appStrings } from "../i18n";
import { brand, lightTheme, makeStyles, radius, space } from "../theme";
import { AppText, Button, initialOf } from "../ui";

const t = appStrings();

const PREVIEW_AVATAR = 38;
const PREVIEW_GLASS = "rgba(242, 239, 233, 0.94)";
const PREVIEW_GLASS_SOFT = "rgba(242, 239, 233, 0.8)";

export function NotificationsPrimerView({
  frameName,
  onContinue,
  onLater,
}: {
  frameName: string | null;
  onContinue: () => void;
  onLater: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const sender = frameName ?? t.appName;
  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + space.md }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.preview} importantForAccessibility="no-hide-descendants">
          <PreviewBanner sender={sender} body={t.primerCallBanner} when={t.now} glass={PREVIEW_GLASS} />
          <PreviewBanner
            sender={sender}
            body={t.primerMessageBanner}
            when={t.primerMessageWhen}
            glass={PREVIEW_GLASS_SOFT}
          />
        </View>
        <View style={styles.text}>
          <AppText variant="largeTitle" accessibilityRole="header">
            {frameName ? fill(t.primerTitleNamed, { name: frameName }) : t.primerTitle}
          </AppText>
          <AppText>{frameName ? fill(t.primerBodyNamed, { name: frameName }) : t.primerBody}</AppText>
          <AppText variant="subheadline" tone="soft">
            {t.primerWarning}
          </AppText>
        </View>
      </ScrollView>
      <View style={styles.actions}>
        <Button label={t.continue} onPress={onContinue} />
        <Button label={t.later} variant="link" onPress={onLater} />
      </View>
    </View>
  );
}

function PreviewBanner({
  sender,
  body,
  when,
  glass,
}: {
  sender: string;
  body: string;
  when: string;
  glass: string;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.banner, { backgroundColor: glass }]}>
      <View style={styles.bannerAvatar}>
        <AppText variant="headline" style={styles.bannerInitial} allowFontScaling={false}>
          {initialOf(sender)}
        </AppText>
      </View>
      <View style={styles.bannerText}>
        <View style={styles.bannerHead}>
          <AppText variant="subheadline" style={styles.bannerSender} numberOfLines={1}>
            {sender}
          </AppText>
          <AppText variant="footnote" style={styles.bannerWhen}>
            {when}
          </AppText>
        </View>
        <AppText variant="subheadline" style={styles.bannerBody} numberOfLines={1}>
          {body}
        </AppText>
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
    flexGrow: 1,
    justifyContent: "center",
    gap: space.wide,
    paddingVertical: space.section,
  },
  preview: {
    gap: space.gap,
    paddingVertical: space.wide,
    paddingHorizontal: space.edge,
    borderRadius: 28,
    borderCurve: "continuous",
    backgroundColor: brand.marine,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    paddingVertical: space.lg,
    paddingHorizontal: space.xl,
    borderRadius: radius.photo,
    borderCurve: "continuous",
  },
  bannerAvatar: {
    width: PREVIEW_AVATAR,
    height: PREVIEW_AVATAR,
    borderRadius: PREVIEW_AVATAR / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: brand.marine,
  },
  bannerInitial: {
    color: brand.cream,
  },
  bannerText: {
    flex: 1,
    gap: space.hair,
  },
  bannerHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: space.md,
  },
  bannerSender: {
    flexShrink: 1,
    fontWeight: "600",
    color: brand.marine,
  },
  bannerWhen: {
    color: lightTheme.color.inkSoft,
  },
  bannerBody: {
    color: brand.marine,
  },
  text: {
    gap: space.gap,
    paddingHorizontal: space.xs,
  },
  actions: {
    gap: space.sm,
  },
}));
