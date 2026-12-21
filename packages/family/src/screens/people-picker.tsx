import type { PersonTint } from "@kazimo/shared";
import { TextInput, View } from "react-native";
import { haptic } from "../haptics";
import { Icon } from "../Icon";
import { appStrings } from "../i18n";
import { makeStyles, radius, size, space, type, useTheme } from "../theme";
import { AppText, Avatar, Group, GroupRow, Hint, SectionHeader } from "../ui";

const t = appStrings();

const PERSON_AVATAR = 36;
const CHECK_SIZE = 24;
const SEARCH_ICON = 17;

export type PickablePerson = {
  userId: string;
  name: string;
  tint: PersonTint;
  avatarUrl: string | null;
  selected: boolean;
};

export function PeoplePicker({
  query,
  people,
  section,
  hint,
  emptyText,
  onQuery,
  onToggle,
}: {
  query: string;
  people: readonly PickablePerson[];
  section: string;
  hint: string | null;
  emptyText: string;
  onQuery: (query: string) => void;
  onToggle: (userId: string) => void;
}) {
  const styles = useStyles();
  const { color } = useTheme();
  return (
    <View style={styles.picker}>
      <View style={styles.search}>
        <Icon name="search" color={color.inkSoft} size={SEARCH_ICON} />
        <TextInput
          value={query}
          onChangeText={onQuery}
          placeholder={t.searchSomeone}
          placeholderTextColor={color.inkSoft}
          selectionColor={color.accent}
          accessibilityLabel={t.searchSomeone}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={styles.searchInput}
        />
      </View>
      <SectionHeader text={section} />
      {people.length === 0 ? (
        <Group style={styles.empty}>
          <AppText tone="soft">{emptyText}</AppText>
        </Group>
      ) : (
        <Group>
          {people.map((person, index) => (
            <GroupRow
              key={person.userId}
              last={index === people.length - 1}
              height={size.control}
              onPress={() => {
                haptic.select();
                onToggle(person.userId);
              }}
              accessibilityLabel={person.name}
              leading={
                <Avatar
                  name={person.name}
                  look={{ kind: "person", tint: person.tint }}
                  size={PERSON_AVATAR}
                  mxc={person.avatarUrl}
                />
              }
              trailing={
                <View accessibilityState={{ selected: person.selected }}>
                  <Icon
                    name={person.selected ? "selected" : "unselected"}
                    color={person.selected ? color.accent : color.inkFaint}
                    size={CHECK_SIZE}
                  />
                </View>
              }
            >
              <AppText numberOfLines={2}>{person.name}</AppText>
            </GroupRow>
          ))}
        </Group>
      )}
      {hint !== null && <Hint text={hint} />}
    </View>
  );
}

const useStyles = makeStyles(({ color }) => ({
  picker: {
    gap: space.md,
  },
  search: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    borderRadius: radius.input - 2,
    borderCurve: "continuous",
    backgroundColor: color.separator,
  },
  searchInput: {
    flex: 1,
    paddingVertical: space.md,
    fontSize: type.body.fontSize,
    color: color.ink,
  },
  empty: {
    padding: space.edge,
  },
}));
