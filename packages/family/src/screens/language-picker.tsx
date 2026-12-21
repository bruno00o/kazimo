import { FRAME_LANGUAGE_NAMES, FRAME_LANGUAGES, type FrameLanguage } from "@kazimo/shared";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "../Icon";
import { appStrings } from "../i18n";
import { makeStyles, space, useTheme } from "../theme";
import { AppText, ErrorNote, Group, GroupRow, Hint, SheetHeader, TextAction } from "../ui";

const t = appStrings();

const CHECK_ICON = 20;

export function LanguageList({
  selected,
  disabled,
  onSelect,
}: {
  selected: FrameLanguage | null;
  disabled?: boolean;
  onSelect: (lang: FrameLanguage) => void;
}) {
  const { color } = useTheme();
  return (
    <Group>
      {FRAME_LANGUAGES.map((lang, index) => (
        <GroupRow
          key={lang}
          last={index === FRAME_LANGUAGES.length - 1}
          accessibilityLabel={FRAME_LANGUAGE_NAMES[lang]}
          onPress={disabled ? undefined : () => onSelect(lang)}
          trailing={lang === selected ? <Icon name="sent" color={color.accent} size={CHECK_ICON} /> : null}
        >
          <AppText>{FRAME_LANGUAGE_NAMES[lang]}</AppText>
        </GroupRow>
      ))}
    </Group>
  );
}

export function LanguageSheet({
  selected,
  pending,
  failure,
  onSelect,
  onClose,
}: {
  selected: FrameLanguage | null;
  pending: boolean;
  failure: string | null;
  onSelect: (lang: FrameLanguage) => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.sheet, { paddingBottom: insets.bottom + space.md }]}>
      <SheetHeader
        title={t.frameLanguage}
        trailing={<TextAction label={t.done} strong onPress={onClose} />}
      />
      <ScrollView contentContainerStyle={styles.body}>
        <LanguageList selected={selected} disabled={pending} onSelect={onSelect} />
        <Hint text={t.frameLanguageHint} />
        <ErrorNote text={failure} />
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(({ color }) => ({
  sheet: {
    flex: 1,
    paddingTop: space.md,
    paddingHorizontal: space.edge,
    backgroundColor: color.ground,
  },
  body: {
    gap: space.lg,
    paddingTop: space.md,
    paddingBottom: space.section,
  },
}));
