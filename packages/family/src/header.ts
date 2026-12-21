import { DefaultTheme, type Theme as NavigationTheme } from "expo-router";
import type { NativeStackNavigationOptions } from "expo-router/native-stack";
import { useMemo } from "react";
import { type Theme, useTheme, wordmarkFont } from "./theme";

const navigationThemes = new Map<Theme, NavigationTheme>();

const navigationThemeOf = (theme: Theme): NavigationTheme => {
  const known = navigationThemes.get(theme);
  if (known) return known;
  const { color } = theme;
  const made: NavigationTheme = {
    dark: theme.dark,
    colors: {
      primary: color.accent,
      background: color.ground,
      card: color.ground,
      text: color.ink,
      border: color.separator,
      notification: color.danger,
    },
    fonts: DefaultTheme.fonts,
  };
  navigationThemes.set(theme, made);
  return made;
};

export const useNavigationTheme = (): NavigationTheme => navigationThemeOf(useTheme());

export const useHeaderOptions = (): NativeStackNavigationOptions => {
  const { color } = useTheme();
  return useMemo(
    () => ({
      headerShown: true,
      headerTintColor: color.accent,
      headerStyle: { backgroundColor: color.ground },
      headerLargeStyle: { backgroundColor: color.ground },
      headerShadowVisible: false,
      headerLargeTitleShadowVisible: false,
      headerTitleStyle: { color: color.ink },
      headerLargeTitleStyle: { color: color.ink, fontFamily: wordmarkFont },
      contentStyle: { backgroundColor: color.ground },
    }),
    [color],
  );
};

export const largeTitle = (title: string): NativeStackNavigationOptions => ({
  title,
  headerShown: true,
  headerLargeTitleEnabled: true,
});

export const plainTitle = (title: string): NativeStackNavigationOptions => ({
  title,
  headerShown: true,
  headerLargeTitleEnabled: false,
});

export const sheetPresentation: NativeStackNavigationOptions = {
  presentation: "formSheet",
  sheetGrabberVisible: true,
  sheetAllowedDetents: [0.75, 1],
  sheetInitialDetentIndex: 0,
};

export const modalPresentation: NativeStackNavigationOptions = {
  presentation: "modal",
  headerShown: false,
};
