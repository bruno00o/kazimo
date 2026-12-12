import { Image } from "expo-image";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { appStrings } from "../i18n";
import { brand, makeStyles, space } from "../theme";
import { AppText, Button } from "../ui";

const t = appStrings();

const LAUNCH_SYMBOL = require("../../assets/launch-symbol.png");
const LAUNCH_SYMBOL_SIZE = 120;

export function LaunchView() {
  const styles = useStyles();
  return (
    <View style={styles.launch} accessibilityLabel={t.appName}>
      <Image source={LAUNCH_SYMBOL} style={styles.symbol} contentFit="contain" />
    </View>
  );
}

export function ConnectionErrorView({ onRetry, onSignOut }: { onRetry: () => void; onSignOut: () => void }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom + space.md }]}>
      <View style={styles.body}>
        <AppText variant="title2" style={styles.centered} accessibilityRole="header">
          {t.connectionFailedTitle}
        </AppText>
        <AppText tone="soft" style={styles.centered}>
          {t.connectionFailedBody}
        </AppText>
      </View>
      <View style={styles.actions}>
        <Button label={t.tryAgain} onPress={onRetry} />
        <Button label={t.signOut} variant="link" onPress={onSignOut} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ color }) => ({
  launch: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: brand.marine,
  },
  symbol: {
    width: LAUNCH_SYMBOL_SIZE,
    height: LAUNCH_SYMBOL_SIZE,
  },
  screen: {
    flex: 1,
    paddingHorizontal: space.section,
    backgroundColor: color.ground,
  },
  body: {
    flex: 1,
    justifyContent: "center",
    gap: space.gap,
  },
  centered: {
    textAlign: "center",
  },
  actions: {
    gap: space.sm,
  },
}));
