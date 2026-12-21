import { Stack, ThemeProvider } from "expo-router";
import { StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useNavigationTheme } from "../src/header";
import { useTheme } from "../src/theme";

export default function RootLayout() {
  const { color } = useTheme();
  const navigationTheme = useNavigationTheme();
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ThemeProvider value={navigationTheme}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.ground } }}>
            <Stack.Screen name="(app)" />
            <Stack.Screen name="dev/gallery" options={{ animation: "none" }} />
          </Stack>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
